import { prisma } from '../database/prisma';
import { LangGraphInterviewState } from '../ai/types/interview.types';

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
  version: GraphVersion = 'legacy'
): Promise<boolean> {
  assertVersion(state, version);
  if (expectedSummary !== null) assertVersion(JSON.parse(expectedSummary), version);
  // Compare the original bytes, before legacy state normalization.
  const result = await prisma.chatSession.updateMany({
    where: { id: sessionId, session_type: 'interview', is_deleted: false, summary: expectedSummary },
    data: { summary: JSON.stringify(state) },
  });
  return result.count === 1;
}
