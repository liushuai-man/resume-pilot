import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSessionGraph, type SessionV2 } from '../src/ai/graphs/interview-session.graph';
import { listRuns, runDetail, startSimulation } from '../src/services/interview-run.service';
import { publishSimulationReport } from '../src/services/interview-run-report.service';
import type { EvaluationAgent } from '../src/ai/agents/interview/evaluation.agent';
import { deleteInterviewResult, submitAnswer } from '../src/services/interview.service';
import { prisma } from '../src/database/prisma';

if (process.env.NODE_ENV !== 'test' || !new URL(process.env.DATABASE_URL!).pathname.endsWith('_test')) {
  throw new Error('Dedicated test database required');
}

const graph = createSessionGraph({
  ask: async () => ({ action: 'next', content: '下一题' }),
  coach: async () => assert.fail(),
});

async function worker(userId: string, sessionId: string) {
  const child = spawn(process.execPath, ['--import', 'tsx', 'tests/interview-resume-worker.ts', userId, sessionId],
    { stdio: ['ignore', 'pipe', 'inherit'], timeout: 20_000 });
  let output = '';
  child.stdout.on('data', data => { output += data; });
  const [code] = await once(child, 'exit');
  assert.equal(code, 0);
  return output;
}

test('PostgreSQL 场次开场去重、修订回滚、暂停、跨进程恢复与提前结束', async t => {
  const userId = randomUUID();
  const resumeId = randomUUID();
  t.after(async () => {
    await prisma.user.deleteMany({ where: { id: userId } });
    await prisma.$disconnect();
  });
  await prisma.user.create({ data: {
    id: userId, github_id: userId, github_login: userId,
    resumes: { create: { id: resumeId, title: '测试简历', content: { blocks: [] } } },
    model_configs: { create: { provider: 'fixture', model_name: 'fixture', api_key: 'unused',
      display_name: 'test', is_default: true } },
  } });
  const input = { resumeId, startKey: randomUUID(), questionCount: 3 };
  const starts = await Promise.all([startSimulation(userId, input), startSimulation(userId, input)]);
  assert.equal(starts[0].sessionId, starts[1].sessionId);
  assert.equal(starts.filter(r => r.duplicate).length, 1);
  assert.equal(await prisma.chatSession.count({ where: { user_id: userId } }), 1);
  await assert.rejects(startSimulation(userId, { ...input, questionCount: 4 }), /CONFLICT/);
  const sessionId = starts[0].sessionId;
  const key = { userId, sessionId };
  const where = { session_id: sessionId };
  const snapshot = async () => {
    const row = await prisma.interviewRun.findUniqueOrThrow({ where, include: { session: true } });
    const state: SessionV2 = JSON.parse(row.session.summary);
    assert.equal(state.revision, row.revision);
    assert.equal(state.phase, row.phase);
    return state;
  };
  const original = await snapshot();
  await assert.rejects(submitAnswer(userId, sessionId, '旧请求', 'legacy'), /CONFLICT/);
  await assert.rejects(graph.resume(randomUUID(), sessionId), /forbidden/);
  await prisma.interviewRun.update({ where, data: { revision: 7 } });
  await assert.rejects(graph.control({ ...key, kind: 'pause', revision: 0 }), /CONFLICT/);
  await prisma.interviewRun.update({ where, data: { revision: 0 } });
  assert.deepEqual(await snapshot(), original);

  const paused = await graph.control({ ...key, kind: 'pause', revision: 0 });
  assert.equal(paused.activeSince, null);
  assert.deepEqual(await graph.control({ ...key, kind: 'pause', revision: 0 }), paused);
  const submission = { ...key, questionId: original.questions[0].id, submissionId: randomUUID(),
    action: 'answer' as const, content: '测试回答', revision: 0 };
  await assert.rejects(graph.submit(submission), /CONFLICT/);
  const active = await graph.control({ ...key, kind: 'unpause', revision: paused.revision });
  assert.equal(active.elapsedMs, paused.elapsedMs);
  await assert.rejects(graph.submit(submission), /CONFLICT/);
  const ack = await graph.submit({ ...submission, revision: active.revision });
  assert.equal(ack.phase, 'awaiting_next');
  const outputs = await Promise.all([worker(userId, sessionId), worker(userId, sessionId)]);
  assert.equal(outputs.join('').match(/GENERATED/g)?.length, 1);
  const advanced = await snapshot();
  assert.equal(advanced.answers.length, 1);
  assert.equal(advanced.questions.length, 2);
  assert.equal(advanced.phase, 'awaiting_answer');
  const skipped = await graph.submit({ ...key, revision: advanced.revision,
    action: 'skip', questionId: advanced.questions[1].id, submissionId: randomUUID(), content: '' });
  const ended = await graph.control({ ...key, kind: 'finish', revision: skipped.revision });
  assert.equal(ended.phase, 'ready_to_finish');
  assert.deepEqual(await snapshot(), ended);
  const [summary] = await listRuns(userId);
  assert.ok('answered' in summary && 'skipped' in summary);
  assert.equal(summary.answered, 1);
  assert.equal(summary.skipped, 1);
  assert.deepEqual(Object.keys(summary.session), ['title']);

  const empty = await startSimulation(userId, { ...input, startKey: randomUUID() });
  const closed = await graph.control({ userId, sessionId: empty.sessionId, kind: 'finish', revision: 0 });
  assert.equal(closed.phase, 'closed');
  assert.equal(await prisma.interviewResult.count({ where: { user_id: userId } }), 0);

  await assert.rejects(publishSimulationReport(randomUUID(), sessionId), /NOT_FOUND/);
  let calls = 0;
  const evaluator: EvaluationAgent = {
    async evaluateBatch(questions, answers) {
      assert.equal(questions.length, 1);
      assert.deepEqual(answers.map(a => a.questionId), [submission.questionId]);
      if (++calls === 1) throw new Error('fixture timeout');
      return { modelCallCount: 1, evaluations: [{ questionId: submission.questionId, score: 8, feedback: '有依据' }] };
    },
  };
  const publish = () => publishSimulationReport(userId, sessionId, evaluator);
  await assert.rejects(publish(), /fixture timeout/);
  assert.equal((await prisma.interviewRun.findUnique({ where })).phase, 'failed');
  const concurrent = await Promise.allSettled([publish(), publish()]);
  assert.ok(concurrent.some(r => r.status === 'fulfilled'));
  const published = await publish();
  assert.equal(calls, 2);
  assert.equal(published.status, 'completed');
  assert.equal(published.score, 80);
  assert.equal(await prisma.interviewResult.count({ where: { user_id: userId } }), 1);
  assert.equal((await prisma.chatSession.findUnique({ where: { id: sessionId } })).summary, null);
  assert.equal(await deleteInterviewResult(published.id, userId), true);

  const job = await prisma.jobDescription.create({ data: {
    user_id: userId, raw_text: '测试岗位', profiles: { create: {
      user_id: userId, version: 1, status: 'confirmed', job_title: '后端开发',
      parser_version: 'fixture', prompt_version: 'fixture',
    } },
  }, include: { profiles: true } });
  const scoped = { ...input, startKey: randomUUID(), jobProfileId: job.profiles[0].id };
  const second = await startSimulation(userId, scoped);
  await prisma.jobDescription.update({ where: { id: job.id }, data: { is_deleted: true } });
  await assert.rejects(startSimulation(userId, { ...scoped, startKey: randomUUID() }), /JOB_PROFILE_NOT_CONFIRMED/);
  const detail = await runDetail(userId, second.sessionId);
  assert.ok('currentQuestion' in detail && detail.currentQuestion);
  assert.equal(detail.targetPosition, '后端开发');
  const next = await graph.submit({ ...submission, sessionId: second.sessionId,
    submissionId: randomUUID(), questionId: detail.currentQuestion.id });
  await graph.control({ userId, sessionId: second.sessionId, revision: next.revision, kind: 'finish' });
  let failedId = '';
  await assert.rejects(publishSimulationReport(userId, second.sessionId, {
    async evaluateBatch() {
      const pending = await prisma.interviewResult.findFirstOrThrow({ where: { session_id: second.sessionId } });
      failedId = pending.id;
      assert.equal(pending.report.interviewContext.jobProfile.jobTitle, '后端开发');
      assert.equal(pending.report.answeredCount, 1);
      await assert.rejects(deleteInterviewResult(failedId, userId), /ALREADY_RUNNING/);
      throw new Error('fixture deletion');
    },
  }), /fixture deletion/);
  assert.equal(await deleteInterviewResult(failedId, randomUUID()), false);
  assert.equal((await listRuns(userId)).length, 1);
  assert.equal(await deleteInterviewResult(failedId, userId), true);
  assert.deepEqual(await listRuns(userId), []);
  await assert.rejects(runDetail(userId, second.sessionId), /NOT_FOUND/);
  await assert.rejects(publishSimulationReport(userId, second.sessionId, evaluator), /NOT_FOUND/);
});
