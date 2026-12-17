import { evaluationVersion as promptVersion, scoringVersion } from './interview-growth';
import { createHash } from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import { EvaluationAgent, validateBatchEvaluations } from '../ai/agents/interview/evaluation.agent';
import { composeReview } from '../ai/agents/interview/simulation-review';
import { MemoryAgent } from '../ai/agents/interview/memory.agent';
import { buildInterviewReport } from '../ai/agents/interview/report-builder';
import type { SessionV2 } from '../ai/graphs/interview-session.graph';
import type { CandidateProfile } from '../ai/types/interview.types';
import { prisma } from '../database/prisma';
import { getDefaultModelConfig } from './model-config.service';

const database: PrismaClient = prisma;
const json = (value: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(value));

const conflict = () => new Error('INTERVIEW_STATE_CONFLICT');

// Report ownership is fenced by the index revision. The activity summary
// remains frozen from ready_to_finish until publication succeeds.
export async function publishSimulationReport(
  userId: string, sessionId: string, evaluator = new EvaluationAgent()
) {
  const owner = { user_id: userId, session_id: sessionId, mode: 'simulation' };
  const run = await database.interviewRun.findFirst({
    where: { ...owner, session: { user_id: userId, is_deleted: false, session_type: 'interview' } },
    include: { result: true, session: { select: { summary: true } } },
  });
  if (!run || run.result?.is_deleted) throw new Error('INTERVIEW_RESULT_NOT_FOUND');
  if (run.result && (run.result.user_id !== userId || run.result.session_id !== sessionId)) throw conflict();
  if (run.phase === 'completed' && run.result) return run.result;
  const summary = run.session.summary;
  if (!summary || !['ready_to_finish', 'failed', 'generating'].includes(run.phase)) throw conflict();
  if (run.phase === 'generating' && Date.now() - run.updated_at.getTime() < 180_000) {
    throw new Error('INTERVIEW_NODE_ALREADY_RUNNING');
  }
  const state: SessionV2 = JSON.parse(summary);
  if (state.graphVersion !== 'main-v2' || state.userId !== userId || state.mode !== 'simulation'
    || state.phase !== 'ready_to_finish' || !state.isFinished) throw conflict();
  const answers = state.answers.filter(a => !state.skipped.includes(a.questionId));
  const ids = new Set(answers.map(a => a.questionId));
  const questions = state.questions.filter(q => ids.has(q.id));
  if (!answers.length || questions.length !== answers.length || ids.size !== answers.length) throw conflict();
  const model = await getDefaultModelConfig(userId);
  if (!model) throw new Error('MODEL_CONFIG_REQUIRED');
  const inputHash = createHash('sha256').update(JSON.stringify({
    questions, answers, skipped: state.skipped, position: state.targetPosition,
    resume: state.resumeSnapshot, job: state.jobProfileSnapshot, rubric: state.rubricSnapshot,
    promptVersion, model: [model.provider, model.model_name], scoring: scoringVersion,
  })).digest('hex');
  const checkpoint = run.result?.evaluation_input_hash === inputHash ? run.result.evaluation_checkpoint : null;
  const task = await database.$transaction(async tx => {
    const pending = run.result ?? await tx.interviewResult.create({
      data: { user_id: userId, session_id: sessionId, resume_id: state.resumeId,
        position: state.targetPosition, status: 'generating', score: 0, report: {} },
    });
    const claimed = await tx.interviewRun.updateMany({
      where: { ...owner, revision: run.revision, phase: run.phase },
      data: { result_id: pending.id, phase: 'generating', revision: { increment: 1 } },
    });
    if (!claimed.count) throw conflict();
    return tx.interviewResult.update({
      where: { id: pending.id, is_deleted: false },
      data: { status: 'generating', current_node: 'batch_evaluation', failed_node: null, error_message: null,
        report: json({ answeredCount: answers.length, interviewContext: {
          resume: { title: state.resumeSnapshot.title },
          jobProfile: state.jobProfileSnapshot && {
            jobTitle: state.jobProfileSnapshot.jobTitle, version: state.jobProfileSnapshot.version,
          },
        } }),
        evaluation_input_hash: inputHash, evaluation_checkpoint: checkpoint ?? [] },
    });
  });
  const claim = { ...owner, revision: run.revision + 1, phase: 'generating', result_id: task.id };
  const resultKey = { id: task.id, user_id: userId, is_deleted: false, status: 'generating' };
  let node = 'batch_evaluation';
  try {
    const reuse = Array.isArray(checkpoint) && checkpoint.length > 0;
    const batch = reuse ? { evaluations: checkpoint, modelCallCount: 0 }
      : await evaluator.evaluateBatch(questions, answers, state.resumeText, state.targetPosition, state.rubricSnapshot, userId, true);
    const evaluations = validateBatchEvaluations(batch.evaluations, [...ids]);
    await database.$transaction(async tx => {
      const held = await tx.interviewRun.updateMany({ where: claim, data: { updated_at: new Date() } });
      if (!held.count) throw conflict();
      await tx.interviewResult.update({ where: resultKey,
        data: { evaluation_checkpoint: json(evaluations), current_node: 'report_composition' } });
    });
    node = 'report_composition';
    const memory = new MemoryAgent();
    const profile = evaluations.reduce<CandidateProfile>((p, e) => memory.updateProfile(p, e),
      { skills: {}, overallLevel: 0 });
    const report = {
      ...buildInterviewReport(questions, answers, evaluations, state.rubricSnapshot, profile, 'main-group'),
      review: composeReview(questions, answers, evaluations, state.resumeText),
      questionEvaluations: evaluations, questions: state.questions, answers: state.answers, skipped: state.skipped,
      interviewContext: {
        personalization: state.personalization,
        interviewer: state.persona && { name: state.persona.name, traits: state.persona.traits, revision: state.persona.revision },
        resume: { title: state.resumeSnapshot.title, updatedAt: state.resumeSnapshot.updatedAt },
        jobProfile: state.jobProfileSnapshot, rubric: state.rubricSnapshot,
      },
      evaluationAudit: { promptVersion, turnPromptVersion: state.turnPromptVersion,
        modelVersion: model.model_name, rubricVersion: state.rubricSnapshot.version,
        modelCallCount: batch.modelCallCount, reusedCheckpoint: reuse, scoring: scoringVersion },
    };
    node = 'report_publication';
    return await database.$transaction(async tx => {
      const held = await tx.interviewRun.updateMany({
        where: claim, data: { phase: 'completed', revision: { increment: 1 } },
      });
      if (!held.count) throw conflict();
      const cleared = await tx.chatSession.updateMany({
        where: { id: sessionId, user_id: userId, summary, is_deleted: false }, data: { summary: null },
      });
      if (!cleared.count) throw conflict();
      return tx.interviewResult.update({ where: resultKey, data: {
        status: 'completed', report: json(report), score: report.overallScore,
        completed_at: new Date(), current_node: 'report_published',
      } });
    });
  } catch (err) {
    await database.$transaction(async tx => {
      const held = await tx.interviewRun.updateMany({
        where: claim, data: { phase: 'failed', revision: { increment: 1 } },
      });
      if (held.count) await tx.interviewResult.updateMany({ where: resultKey,
        data: { status: 'failed', failed_node: node, error_message: '报告生成失败，请重试' } });
    });
    throw err;
  }
}
