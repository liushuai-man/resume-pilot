import { createHash } from 'node:crypto';
import { prisma } from '../database/prisma';
import { prepareInterview } from './interview.service';
import type { SessionV2 } from '../ai/graphs/interview-session.graph';

export interface StartSimulation {
  startKey: string;
  resumeId: string;
  jobProfileId?: string;
  targetPosition?: string;
  questionCount?: number;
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
  const { session, firstQuestion } = await prepareInterview(userId, resumeId, position, questionCount, jobProfileId);
  firstQuestion.content = '请简单介绍一下你自己，包括教育背景、技术栈和项目经历。';
  const state: SessionV2 = {
    ...session, graphVersion: 'main-v2', revision: 0, mode: 'simulation',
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
