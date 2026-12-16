import { createHash } from 'node:crypto';
import { prisma } from '../database/prisma';
import { prepareInterview } from './interview.service';
import { createSessionGraph, elapsedTime, type SessionV2, type Submission } from '../ai/graphs/interview-session.graph';
import { mainProgress } from '../ai/graphs/interview-turn.graph';
import { askSimulationQuestion, turnPromptVersion } from '../ai/agents/interview/simulation-turn';
import { publishSimulationReport } from './interview-run-report.service';
import { freezePersona } from './interview-persona.service';

export interface StartSimulation {
  startKey: string;
  resumeId: string;
  jobProfileId?: string;
  targetPosition?: string;
  questionCount?: number;
  personaRef?: { id: string; revision: number };
  override?: string;
  practiceTopic?: string;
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
    input.personaRef?.id, input.personaRef?.revision, input.override, input.practiceTopic,
  ])).digest('hex');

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
  const persona = await freezePersona(userId, input.personaRef, input.override);
  const { session, firstQuestion } = await prepareInterview(userId, resumeId, position, questionCount, jobProfileId, input.practiceTopic);
  firstQuestion.content = '请简单介绍一下你自己，包括教育背景、技术栈和项目经历。';
  const state: SessionV2 = {
    ...session, graphVersion: 'main-v2', revision: 0, mode: 'simulation', turnPromptVersion, persona,
    phase: 'awaiting_answer', skipped: [], elapsedMs: 0, activeSince: Date.now(),
  };
  try {
    // Prisma nested create rolls the session back if the concurrent start wins.
    const created = await prisma.chatSession.create({
      data: {
        user_id: userId, resume_id: resumeId, session_type: 'interview',
        title: `${session.resumeSnapshot.title} - 面试`, summary: JSON.stringify(state),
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

export async function listSimulations(userId: string) {
  return prisma.interviewRun.findMany({
    where: { user_id: userId, mode: 'simulation', phase: { notIn: ['completed', 'closed'] },
      session: { user_id: userId, is_deleted: false, session_type: 'interview' } },
    select: { session_id: true, phase: true, revision: true, updated_at: true,
      session: { select: { title: true } } },
    orderBy: { updated_at: 'desc' }, take: 50,
  });
}

export async function simulationDetail(userId: string, sessionId: string) {
  const run = await prisma.interviewRun.findFirst({
    where: { user_id: userId, session_id: sessionId, mode: 'simulation',
      session: { user_id: userId, is_deleted: false, session_type: 'interview' } },
    select: { phase: true, revision: true, result_id: true, session: { select: { summary: true } } },
  });
  if (!run) throw new Error('INTERVIEW_RESULT_NOT_FOUND');
  const base = { sessionId, phase: run.phase as string, revision: run.revision as number, resultId: run.result_id };
  if (run.phase === 'completed') return base;
  const state: SessionV2 = JSON.parse(run.session.summary);
  if (state?.graphVersion !== 'main-v2' || state.userId !== userId || state.mode !== 'simulation') {
    throw new Error('INTERVIEW_STATE_CONFLICT');
  }
  const { mainIndex, followUpsUsed } = mainProgress(state, state.skipped);
  return {
    ...base, elapsedMs: elapsedTime(state), targetPosition: state.targetPosition,
    interviewer: state.persona && { name: state.persona.name, traits: state.persona.traits, style: state.persona.style },
    resumeId: state.resumeId, resumeTitle: state.resumeSnapshot.title,
    questions: state.questions, answers: state.answers, skipped: state.skipped,
    currentQuestion: ['awaiting_answer', 'paused'].includes(run.phase) ? state.questions[state.currentQuestionIndex] : null,
    pendingSubmissionId: state.turnCheckpoint?.submissionId,
    progress: { mainIndex, followUpsUsed, mainLimit: state.maxQuestions, mainMin: state.minQuestions },
  };
}

export function simulationSession(userId: string, sessionId: string) {
  const parent = createSessionGraph({
    ask: input => askSimulationQuestion(userId, input),
    async coach() { throw new Error('INTERVIEW_STATE_CONFLICT'); },
  });
  const key = { userId, sessionId };
  const detail = () => simulationDetail(userId, sessionId);
  return {
    submit: (input: Omit<Submission, 'userId' | 'sessionId'>) =>
      parent.submit({ ...input, ...key }),
    async next(submissionId: string) {
      await parent.resume(userId, sessionId, submissionId);
      return detail();
    },
    async control(kind: 'pause' | 'unpause' | 'finish', revision: number) {
      const current = await detail();
      if (kind === 'finish' && current.phase === 'completed') return current;
      if (kind !== 'finish' || !['failed', 'generating', 'ready_to_finish'].includes(current.phase)) {
        const state = await parent.control({ ...key, kind, revision });
        if (state.phase !== 'ready_to_finish') return detail();
      }
      await publishSimulationReport(userId, sessionId);
      return detail();
    },
  };
}
