import { prisma } from '../database/prisma';
import type { Prisma } from '@prisma/client';
import type { SessionV2 } from '../ai/graphs/interview-session.graph';
import { LangGraphInterviewState } from '../ai/types/interview.types';

export function practiceCounts(attempts: readonly { retry: boolean; hint?: string }[]) {
  const counts = { independent: 0, hinted: 0, retries: 0 };
  for (const a of attempts) {
    if (a.retry) counts.retries++;
    else if (a.hint) counts.hinted++;
    else counts.independent++;
  }
  return counts;
}

export async function loadInterviewState(
  userId: string,
  sessionId: string
): Promise<LangGraphInterviewState> {
  return (await loadInterviewSnapshot(userId, sessionId)).state;
}

type GraphVersion = 'legacy' | 'main-v2';

function assertVersion(state: LangGraphInterviewState, expected: GraphVersion) {
  const version = 'graphVersion' in state ? state.graphVersion : undefined;
  if (expected === 'legacy' ? version !== undefined : version !== expected) {
    throw new Error('INTERVIEW_STATE_CONFLICT');
  }
}

export async function loadInterviewSnapshot(
  userId: string, sessionId: string, expected: GraphVersion = 'legacy'
) {
  const session = await prisma.chatSession.findFirst({
    where: {
      id: sessionId,
      user_id: userId,
      session_type: 'interview',
      is_deleted: false,
    },
    select: { summary: true },
  });

  if (!session) throw new Error('Interview session not found or forbidden');
  if (!session.summary) throw new Error('Interview session is no longer active');

  let state: LangGraphInterviewState;
  try {
    state = JSON.parse(session.summary);
    if (!state || typeof state !== 'object') throw new Error();
  } catch {
    throw new Error('Interview session state is invalid');
  }
  assertVersion(state, expected);
  if (expected === 'main-v2') return { state, summary: session.summary };

  try {
    // 兼容升级前已经开始、尚未结束的面试会话。
    state.resumeSnapshot ||= {
      title: '简历',
      content: state.resumeContent,
      updatedAt: new Date(0).toISOString(),
    };
    state.jobProfileSnapshot ??= null;
    state.coveredDimensions ||= {};
    state.questions = state.questions.map((question) => ({
      ...question,
      dimensionKeys: question.dimensionKeys || (question.isIntroduction ? ['communication'] : ['technical']),
    }));
    state.rubricSnapshot ||= {
      version: 'interview-rubric-v1',
      mode: 'general',
      dimensions: [
        { key: 'technical', label: '技术能力', weight: 0.4 },
        { key: 'communication', label: '表达能力', weight: 0.3 },
        { key: 'project', label: '项目深度', weight: 0.3 },
      ],
    };
    return { state, summary: session.summary };
  } catch {
    throw new Error('Interview session state is invalid');
  }
}

export async function saveInterviewState(
  sessionId: string,
  state: LangGraphInterviewState,
  expectedSummary: string | null = null,
): Promise<boolean> {
  assertVersion(state, 'legacy');
  if (expectedSummary !== null) assertVersion(JSON.parse(expectedSummary), 'legacy');
  // Compare the original bytes, before legacy state normalization.
  const result = await prisma.chatSession.updateMany({
    where: { id: sessionId, session_type: 'interview', is_deleted: false, summary: expectedSummary },
    data: { summary: JSON.stringify(state) },
  });
  return result.count === 1;
}

// The index and summary must advance together, including lease changes.
export async function saveRunState(
  userId: string, sessionId: string, state: SessionV2, summary: string
): Promise<boolean> {
  const previous: SessionV2 = JSON.parse(summary);
  assertVersion(previous, 'main-v2');
  assertVersion(state, 'main-v2');
  if (previous.revision !== state.revision || previous.mode !== state.mode || state.userId !== userId) {
    throw new Error('INTERVIEW_STATE_CONFLICT');
  }
  const revision = state.revision + 1;
  const completed = state.mode === 'coaching' && state.phase === 'completed';
  const saved = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const session = await tx.chatSession.updateMany({
      where: { id: sessionId, user_id: userId, session_type: 'interview', is_deleted: false, summary },
      data: { summary: completed ? null : JSON.stringify({ ...state, revision }) },
    });
    if (!session.count) return false;
    const index = await tx.interviewRun.updateMany({
      where: { session_id: sessionId, user_id: userId, mode: state.mode,
        revision: previous.revision, phase: previous.phase },
      data: { phase: state.phase, revision },
    });
    if (index.count !== 1) throw new Error('INTERVIEW_STATE_CONFLICT');
    if (completed) {
      const { goal, attempts } = state.practice!;
      const questions = new Set(attempts.map(a => a.questionId)).size;
      const { independent, hinted, retries } = practiceCounts(attempts);
      await tx.practiceSummary.create({ data: {
        user_id: userId, session_id: sessionId, goal,
        attempts: JSON.parse(JSON.stringify(attempts)),
        summary: `练习 ${questions} 题，作答 ${attempts.length} 次，独立初答 ${independent} 次，提示后初答 ${hinted} 次，反馈后重答 ${retries} 次。`,
      } });
    }
    return true;
  });
  if (saved) state.revision = revision;
  return saved;
}
