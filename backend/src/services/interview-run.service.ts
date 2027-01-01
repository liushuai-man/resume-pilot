import { createHash } from 'node:crypto';
import { prisma } from '../database/prisma';
import { personalizePlan } from './interview-growth';
import { prepareInterview } from './interview.service';
import { createSessionGraph, elapsedTime, type SessionV2, type Submission } from '../ai/graphs/interview-session.graph';
import { mainProgress } from '../ai/graphs/interview-turn.graph';
import { askSimulationQuestion, turnPromptVersion } from '../ai/agents/interview/simulation-turn';
import { publishSimulationReport } from './interview-run-report.service';
import { freezePersona } from './interview-persona.service';
import { getDefaultModelConfig } from './model-config.service';
import { createInitialInterviewState } from '../ai/graphs/interview.graph';
import { PracticeCoach, coachingVersion, exercise, trainingPlans, practiceStages, type Practice } from '../ai/agents/interview/coaching-turn';
import type { PracticeAction } from '../ai/graphs/interview-session.graph';

export interface StartSimulation {
  startKey: string;
  resumeId: string;
  jobProfileId?: string;
  targetPosition?: string;
  questionCount?: number;
  personaRef?: { id: string; revision: number };
  override?: string;
  practiceTopic?: string;
  personalized?: boolean;
}

export async function startSimulation(userId: string, input: StartSimulation) {
  const { startKey, resumeId, jobProfileId, questionCount } = input;
  const position = input.targetPosition?.trim() || undefined;
  if (!startKey?.trim() || startKey.length > 128 || !resumeId
    || (questionCount !== undefined && (!Number.isInteger(questionCount) || questionCount < 3 || questionCount > 10))) {
    throw new Error('INTERVIEW_INVALID_START');
  }
  const hash = createHash('sha256').update(JSON.stringify([
    'main-v2', 'simulation', resumeId, jobProfileId, position, questionCount,
    input.personaRef?.id, input.personaRef?.revision, input.override, input.practiceTopic, ...(input.personalized ? [true] : []),
  ])).digest('hex');

  return openRun(userId, startKey, hash, async () => {
    const persona = await freezePersona(userId, input.personaRef, input.override);
    const { session, firstQuestion, modelVersion } = await prepareInterview(userId, resumeId, position, questionCount, jobProfileId, input.practiceTopic);
    const personalization = await personalizePlan(!!input.personalized && !input.practiceTopic, session, modelVersion,
      () => prisma.interviewResult.findMany({
        where: { user_id: userId, position: session.targetPosition, status: 'completed', is_deleted: false,
          run: { user_id: userId, mode: 'simulation', phase: 'completed' } },
        orderBy: [{ completed_at: 'desc' }, { id: 'desc' }], take: 50, select: { id: true, report: true },
      }));
    firstQuestion.content = '请简单介绍一下你自己，包括教育背景、技术栈和项目经历。';
    return {
      ...session, graphVersion: 'main-v2', revision: 0, mode: 'simulation', turnPromptVersion, persona, personalization,
      phase: 'awaiting_answer', skipped: [], elapsedMs: 0, activeSince: Date.now(),
    };
  });
}

export function startPractice(userId: string, startKey: string, goal: string,
  options: { personaRef?: StartSimulation['personaRef']; plan?: keyof typeof trainingPlans } = {}) {
  const { personaRef, plan } = options;
  const hash = createHash('sha256').update(JSON.stringify(['main-v2', 'coaching', goal, ...(plan || personaRef ? [plan, personaRef?.id, personaRef?.revision] : [])])).digest('hex');
  return openRun(userId, startKey, hash, async () => {
    if (!await getDefaultModelConfig(userId)) throw new Error('MODEL_CONFIG_REQUIRED');
    const { session } = createInitialInterviewState('', {}, goal, 3, 'fixed', userId);
    const persona = personaRef ? await freezePersona(userId, personaRef) : undefined;
    const practice: Practice = { goal, order: [...trainingPlans[plan ?? 'project']], attempts: [], actions: [], exercise: 0 };
    session.resumeSnapshot.title = '目标练习';
    return {
      ...session, questions: [exercise(practice)], practice, persona, graphVersion: 'main-v2', revision: 0,
      mode: 'coaching', turnPromptVersion: coachingVersion, phase: 'awaiting_answer',
      skipped: [], elapsedMs: 0, activeSince: Date.now(),
    };
  });
}

async function openRun(userId: string, startKey: string, hash: string, prepare: () => Promise<SessionV2>) {
  async function replay() {
    const existing = await prisma.interviewRun.findUnique({
      where: { user_id_start_key: { user_id: userId, start_key: startKey } },
      select: { session_id: true, request_hash: true, session: { select: { user_id: true, is_deleted: true } } },
    });
    if (!existing) return null;
    if (existing.request_hash !== hash || existing.session.is_deleted || existing.session.user_id !== userId) {
      throw new Error('INTERVIEW_STATE_CONFLICT');
    }
    return { sessionId: existing.session_id as string, duplicate: true };
  }

  const previous = await replay();
  if (previous) return previous;
  const state = await prepare();
  try {
    // Prisma nested create rolls the session back if the concurrent start wins.
    const created = await prisma.chatSession.create({
      data: {
        user_id: userId, resume_id: state.resumeId || null, session_type: 'interview',
        title: state.practice ? '陪练 · ' + state.practice.goal : `${state.resumeSnapshot.title} - 面试`, summary: JSON.stringify(state),
        interview_run: { create: {
          user_id: userId, start_key: startKey, request_hash: hash, mode: state.mode, phase: state.phase,
        } },
      },
      select: { id: true },
    });
    return { sessionId: created.id as string, duplicate: false };
  } catch (err) {
    if ((err as { code?: string }).code === 'P2002') {
      const winner = await replay();
      if (winner) return winner;
    }
    throw err;
  }
}

export async function listRuns(userId: string) {
  const database: import('@prisma/client').PrismaClient = prisma;
  const rows = await database.interviewRun.findMany({
    where: { user_id: userId, mode: { in: ['simulation', 'coaching'] }, phase: { notIn: ['completed', 'closed'] },
      OR: [{ result_id: null }, { result: { is_deleted: false, user_id: userId } }],
      session: { user_id: userId, is_deleted: false, session_type: 'interview' } },
    select: { session_id: true, mode: true, phase: true, revision: true, updated_at: true,
      session: { select: { title: true, summary: true } } },
    orderBy: { updated_at: 'desc' }, take: 50,
  });
  return rows.map(({ session, ...row }) => {
    const base = { ...row, session: { title: session.title } };
    try {
      const state: SessionV2 = JSON.parse(session.summary ?? 'null');
      if (state?.graphVersion !== 'main-v2' || state.userId !== userId || state.mode !== row.mode) return base;
      return {
        ...base, targetPosition: state.targetPosition, resumeTitle: state.resumeSnapshot.title,
        profileVersion: state.jobProfileSnapshot?.version,
        answered: state.practice?.attempts.length ?? state.answers.filter(a => !state.skipped.includes(a.questionId)).length,
        skipped: state.skipped.length,
      };
    } catch {
      return base;
    }
  });
}

export async function practiceSummaries(userId: string, sessionId?: string) {
  const where = { user_id: userId, run: { user_id: userId, mode: 'coaching', phase: 'completed',
    session: { user_id: userId, is_deleted: false, session_type: 'interview' } } };
  if (!sessionId) return prisma.practiceSummary.findMany({ where, orderBy: { completed_at: 'desc' }, take: 50,
    select: { session_id: true, goal: true, summary: true, completed_at: true } });
  const row = await prisma.practiceSummary.findFirst({ where: { ...where, session_id: sessionId } });
  if (!row) throw new Error('INTERVIEW_RESULT_NOT_FOUND');
  return row;
}

export async function runDetail(userId: string, sessionId: string) {
  const run = await prisma.interviewRun.findFirst({
    where: { user_id: userId, session_id: sessionId, mode: { in: ['simulation', 'coaching'] },
      session: { user_id: userId, is_deleted: false, session_type: 'interview' } },
    select: { mode: true, phase: true, revision: true, result_id: true, session: { select: { summary: true } } },
  });
  if (!run) throw new Error('INTERVIEW_RESULT_NOT_FOUND');
  const base = { sessionId, mode: run.mode, phase: run.phase as string, revision: run.revision as number, resultId: run.result_id,
    summaryId: run.phase === 'completed' && run.mode === 'coaching' ? sessionId : undefined };
  if (run.phase === 'completed') return base;
  const state: SessionV2 = JSON.parse(run.session.summary);
  if (state?.graphVersion !== 'main-v2' || state.userId !== userId || state.mode !== run.mode) {
    throw new Error('INTERVIEW_STATE_CONFLICT');
  }
  const { mainIndex, followUpsUsed } = mainProgress(state, state.skipped);
  return {
    ...base, personalization: state.personalization, elapsedMs: elapsedTime(state), targetPosition: state.targetPosition,
    interviewer: state.persona && { name: state.persona.name, traits: state.persona.traits, style: state.persona.style },
    resumeId: state.resumeId, resumeTitle: state.resumeSnapshot.title,
    questions: state.questions, answers: state.answers, skipped: state.skipped,
    practice: state.practice && { stages: practiceStages(state.practice), goal: state.practice.goal, hint: state.practice.hint, attempts: state.practice.attempts,
      replacementsLeft: 3 - state.practice.actions.filter(a => a.action === 'replace').length },
    currentQuestion: state.practice ? state.questions.at(-1)
      : ['awaiting_answer', 'paused'].includes(run.phase) ? state.questions[state.currentQuestionIndex] : null,
    pendingSubmissionId: state.turnCheckpoint?.submissionId,
    progress: { mainIndex, followUpsUsed, mainLimit: state.maxQuestions, mainMin: state.minQuestions },
  };
}

export function runSession(userId: string, sessionId: string) {
  const parent = createSessionGraph({
    ask: input => askSimulationQuestion(userId, input),
    coach: input => new PracticeCoach().review(userId, input),
  });
  const key = { userId, sessionId };
  const detail = () => runDetail(userId, sessionId);
  return {
    async practice(action: PracticeAction) {
      await parent.control({ ...key, ...action, kind: 'practice' });
      return detail();
    },
    submit: (input: Omit<Submission, 'userId' | 'sessionId'>) =>
      parent.submit({ ...input, ...key }),
    async next(submissionId: string) {
      await parent.resume(userId, sessionId, submissionId);
      return detail();
    },
    async control(kind: 'pause' | 'unpause' | 'finish', revision: number) {
      const current = await detail();
      if (kind === 'finish' && ['completed', 'closed'].includes(current.phase)) return current;
      if (current.mode === 'coaching') {
        await parent.control({ ...key, kind, revision });
        return detail();
      }
      if (kind !== 'finish' || !['failed', 'generating', 'ready_to_finish'].includes(current.phase)) {
        const state = await parent.control({ ...key, kind, revision });
        if (state.phase !== 'ready_to_finish') return detail();
      }
      await publishSimulationReport(userId, sessionId);
      return detail();
    },
  };
}
