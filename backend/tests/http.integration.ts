import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import jwt from 'jsonwebtoken';

// Never run fixtures or cleanup against a developer's normal database.
const database = new URL(process.env.DATABASE_URL || 'postgresql://localhost/missing');
if (!database.pathname.endsWith('_test')) {
  throw new Error('Integration tests require a dedicated database whose name ends with _test');
}
const { app } = await import('../src/app');
const { prisma } = await import('../src/database/prisma');
const { EvaluationAgent } = await import('../src/ai/agents/interview/evaluation.agent');
const owner = randomUUID();
const outsider = randomUUID();
const resumeId = randomUUID();
let server: Server;
let base: string;

const cookie = (userId: string) => `token=${jwt.sign({ userId }, process.env.JWT_SECRET!, { expiresIn: '5m' })}`;

before(async () => {
  await prisma.$connect();
  await prisma.user.createMany({ data: [owner, outsider].map((id) => ({
    id, github_id: `integration-${id}`, github_login: `integration-${id}`,
  })) });
  await prisma.resume.create({ data: {
    id: resumeId, user_id: owner, title: 'Integration fixture', content: { blocks: [] },
  } });
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  if (server) await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  try {
    await prisma.user.deleteMany({ where: { id: { in: [owner, outsider] } } });
  } finally {
    await prisma.$disconnect();
  }
});

test('health endpoint and credentialed CORS are available', async () => {
  const response = await fetch(`${base}/health`, { headers: { Origin: 'http://localhost:5173' } });
  assert.equal(response.status, 200);
  assert.equal(((await response.json()) as { status: string }).status, 'ok');
  assert.equal(response.headers.get('access-control-allow-origin'), 'http://localhost:5173');
  assert.equal(response.headers.get('access-control-allow-credentials'), 'true');
});

test('missing and invalid cookies cannot read private resumes', async () => {
  for (const headers of [{} as Record<string, string>, { Cookie: 'token=invalid' }]) {
    const response = await fetch(`${base}/api/resume/${resumeId}`, { headers });
    assert.equal(response.status, 401);
  }
});

test('无简历陪练独立开关、反馈恢复、提示重答与小结隔离', async t => {
  const { PracticeCoach } = await import('../src/ai/agents/interview/coaching-turn');
  const previous = process.env.INTERVIEW_COACHING_ENABLED;
  t.after(() => {
    if (previous === undefined) delete process.env.INTERVIEW_COACHING_ENABLED;
    else process.env.INTERVIEW_COACHING_ENABLED = previous;
  });
  const call = async (path: string, body?: unknown, status = 200, actor = outsider) => {
    const response = await fetch(base + '/api/interview/v2' + path, {
      method: body ? 'POST' : 'GET', headers: { Cookie: cookie(actor), 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    assert.equal(response.status, status, path);
    return (await response.json() as { data: any }).data;
  };
  let calls = 0;
  t.mock.method(PracticeCoach.prototype, 'review', async () => {
    if (!calls++) throw new Error('offline');
    return { content: '补充取舍依据', model: 'fixture' };
  });
  const start = { startKey: randomUUID(), mode: 'coaching', goal: '项目表达',
    personaRef: { id: 'lin', revision: 1 }, plan: 'decisions' };
  process.env.INTERVIEW_COACHING_ENABLED = 'false';
  await call('/start', start, 404);
  process.env.INTERVIEW_COACHING_ENABLED = 'true';
  await call('/start', { ...start, goal: ' ' }, 400);
  await prisma.userModelConfig.create({ data: { user_id: outsider, provider: 'fixture', model_name: 'fixture',
    api_key: 'unused', display_name: 'fixture', is_default: true } });
  let s = await call('/start', start);
  const sessionId = s.sessionId;
  assert.equal((await call('/start', start)).sessionId, sessionId);
  assert.match(s.currentQuestion.content, /项目表达/);
  assert.equal(s.interviewer.name, '林知夏');
  assert.deepEqual(s.practice.stages, ['方案取舍', '资源约束', '反思改进']);
  await call('/start', { ...start, plan: 'outcomes' }, 409);
  const path = '/sessions/' + sessionId;
  const act = (action: string) => ({ revision: s.revision, actionId: randomUUID(), questionId: s.currentQuestion.id, action });
  const actions = path + '/practice-actions';
  process.env.INTERVIEW_COACHING_ENABLED = 'false';
  await call(actions, act('hint'), 404, owner);
  const replace = act('replace');
  s = await call(actions, replace);
  assert.equal((await call(actions, replace)).revision, s.revision);
  await call(actions, { ...replace, action: 'hint' }, 409);
  s = await call(actions, act('hint'));
  assert.ok(s.practice.hint);
  for (let i = 0; i < 2; i++) {
    const submissionId = randomUUID();
    const payload = { sessionId, submissionId, revision: s.revision, questionId: s.currentQuestion.id,
      action: 'answer', answer: '我的方案' + i };
    assert.equal((await call('/answer', payload)).phase, 'awaiting_feedback');
    assert.equal((await call('/answer', payload)).duplicate, true);
    const next = { sessionId, submissionId };
    if (!i) {
      await call('/next-question', next, 500);
      assert.equal((await call(path)).pendingSubmissionId, submissionId);
    }
    s = await call('/next-question', next);
    assert.equal(s.phase, 'reviewing');
    assert.equal((await call('/next-question', next)).practice.attempts.length, i + 1);
    s = await call(actions, act(i ? 'advance' : 'retry'));
  }
  assert.equal(calls, 3);
  assert.equal(s.progress.mainIndex, 2);
  assert.equal(s.practice.hint, undefined);
  const finish = { sessionId, revision: s.revision };
  assert.equal((await call('/finish', finish)).summaryId, sessionId);
  assert.equal((await call('/finish', finish)).summaryId, sessionId);
  const summary = '/practice-summaries/' + sessionId;
  await call(summary, undefined, 404, owner);
  const row = await call(summary);
  assert.equal(row.attempts.length, 2);
  assert.ok(row.attempts[0].hint && row.attempts[1].retry);
  assert.equal(row.attempts[0].coach.name, '林知夏');
  assert.equal(row.attempts[0].stage, '个人贡献');
  assert.match(row.summary, /独立初答 0 次，提示后初答 1 次，反馈后重答 1 次/);
  assert.equal((await call('/practice-summaries')).length, 1);
  assert.equal(await prisma.interviewResult.count({ where: { session_id: sessionId } }), 0);
  assert.equal((await prisma.chatSession.findUnique({ where: { id: sessionId } })).summary, null);
});

test('新版实战 HTTP 与 SSE 共用场次，关闭开场后仍可恢复和生成报告', async t => {
  const enabled = process.env.INTERVIEW_MAIN_V2_ENABLED;
  const detailed = process.env.INTERVIEW_DETAILED_NEXT_QUESTION;
  t.after(() => {
    if (enabled == null) delete process.env.INTERVIEW_MAIN_V2_ENABLED;
    else process.env.INTERVIEW_MAIN_V2_ENABLED = enabled;
    if (detailed == null) delete process.env.INTERVIEW_DETAILED_NEXT_QUESTION;
    else process.env.INTERVIEW_DETAILED_NEXT_QUESTION = detailed;
  });
  process.env.INTERVIEW_MAIN_V2_ENABLED = 'false';
  process.env.INTERVIEW_DETAILED_NEXT_QUESTION = 'false';
  const evaluate = t.mock.method(EvaluationAgent.prototype, 'evaluateBatch', async (questions: Array<{ id: string }>) =>
    ({ evaluations: questions.map(q => ({ questionId: q.id, score: 8, feedback: '测试评价' })), modelCallCount: 0 }));
  const call = (path: string, body?: unknown, user = owner) => fetch(base + '/api/interview/v2' + path, {
    method: body ? 'POST' : 'GET', headers: { Cookie: cookie(user), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  async function ok(path: string, body?: unknown) {
    const response = await call(path, body);
    assert.equal(response.status, 200, path);
    return (await response.json() as { data: any }).data;
  }
  const input = { resumeId, startKey: randomUUID(), questionCount: 3,
    personaRef: { id: 'chen', revision: 1 }, override: '仅本场追问方案细节' };
  assert.equal((await call('/start', input)).status, 404);
  process.env.INTERVIEW_MAIN_V2_ENABLED = 'true';
  const fields = { name: '苏禾', traits: '温和', style: 'patient', prompt: '关注个人贡献' };
  const created = await ok('/personas', fields);
  input.personaRef.id = created.id;
  const edit = (actor: string, method = 'PATCH', revision = 1) => fetch(base + '/api/interview/v2/personas/' + created.id, {
    method, headers: { Cookie: cookie(actor), 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...fields, name: '新名字', revision }),
  });
  assert.equal((await edit(outsider)).status, 409);
  assert.equal((await edit(outsider, 'DELETE')).status, 409);
  assert.equal((await call('/start', input, outsider)).status, 409);
  await prisma.userModelConfig.create({ data: { user_id: owner, provider: 'fixture', model_name: 'fixture',
    api_key: 'unused', display_name: 'fixture', is_default: true } });
  const start = await ok('/start', input);
  const sessionId = start.sessionId;
  assert.equal((await edit(owner)).status, 200);
  assert.equal((await edit(owner)).status, 409);
  assert.equal((await edit(owner, 'DELETE', 2)).status, 200);
  assert.equal((await call('/start', { ...input, startKey: randomUUID() })).status, 409);
  const frozen = JSON.parse((await prisma.chatSession.findUnique({ where: { id: sessionId } })).summary);
  assert.equal(frozen.persona.prompt, input.override);
  assert.equal(frozen.persona.name, '苏禾');
  assert.equal(JSON.stringify(start).includes(input.override), false);
  const detail = '/sessions/' + sessionId;
  const replay = await (await call('/streams', { ...input, operation: 'start' })).text();
  assert.ok(replay.includes(sessionId) && replay.includes('result.committed'));
  assert.equal((await call('/start', { ...input, questionCount: 4 })).status, 409);
  assert.equal((await call(detail, undefined, outsider)).status, 404);
  assert.equal((await call(detail + '/pause', { revision: 0 }, outsider)).status, 404);
  assert.equal((await ok('/sessions')).length, 1);
  assert.equal('interviewPlan' in start, false);
  process.env.INTERVIEW_MAIN_V2_ENABLED = 'false';
  const pause = await ok(detail + '/pause', { revision: start.revision });
  let state = await ok(detail + '/resume', { revision: pause.revision });
  for (let i = 0; i < 4; i++) {
    const submissionId = randomUUID();
    const payload = { sessionId, submissionId, revision: state.revision, questionId: state.currentQuestion.id,
      ...(i === 2 ? { action: 'skip' } : { action: 'answer', answer: '项目经历' }) };
    assert.equal((await ok('/answer', payload)).phase, 'awaiting_next');
    assert.equal((await ok('/answer', payload)).duplicate, true);
    assert.equal((await ok(detail)).pendingSubmissionId, submissionId);
    if (i === 0) {
      const stream = await call('/streams', { operation: 'next_question', sessionId, submissionId });
      assert.match(await stream.text(), /result.committed/);
    }
    state = await ok('/next-question', { sessionId, submissionId });
  }
  assert.equal(state.phase, 'ready_to_finish');
  assert.equal(state.progress.followUpsUsed, 1);
  const finish = { sessionId, revision: state.revision };
  const done = await ok('/finish', finish);
  assert.equal(done.phase, 'completed');
  assert.equal((await ok('/finish', finish)).resultId, done.resultId);
  assert.equal(evaluate.mock.callCount(), 1);
  assert.equal(evaluate.mock.calls[0].arguments[0].length, 3);
  assert.equal((await ok('/sessions')).length, 0);
  const report = await prisma.interviewResult.findUnique({ where: { id: done.resultId } });
  assert.equal(report.report.interviewContext.interviewer.name, '苏禾');
  assert.equal(JSON.stringify(report.report).includes(input.override), false);
  assert.equal(report.report.review.items.length, 3);
  const { createWorkbenchChatService } = await import('../src/services/workbench-chat.service');
  const review = createWorkbenchChatService(prisma, async request => {
    assert.equal(request.interviewReview?.mode, 'retry');
    assert.equal(request.interviewReview?.answer, '项目经历');
    return '模拟对比反馈';
  });
  const scope = { resultId: done.resultId, questionId: report.report.questions[1].id, mode: 'retry' as const };
  const [first, second] = await Promise.all([review.openReview(owner, scope), review.openReview(owner, scope)]);
  assert.equal(first.id, second.id);
  assert.notEqual(first.id, sessionId);
  await assert.rejects(review.openReview(outsider, scope), /无权/);
  await assert.rejects(review.openReview(owner, { ...scope, questionId: report.report.skipped[0] }), /无权/);
  await review.send(owner, first.id, randomUUID(), '补充证据', () => {}, undefined, scope);
  assert.equal((await review.detail(owner, first.id, scope)).messages.length, 2);
  const unchanged = await prisma.interviewResult.findUnique({ where: { id: done.resultId } });
  assert.equal(unchanged.score, report.score);
  assert.deepEqual(unchanged.report, report.report);
  await prisma.interviewResult.update({ where: { id: done.resultId }, data: { is_deleted: true } });
  await assert.rejects(review.detail(owner, first.id, scope), /无权/);
});

test('owner can read a resume; another user cannot read, update, or delete it', async () => {
  const response = await fetch(`${base}/api/resume/${resumeId}`, { headers: { Cookie: cookie(owner) } });
  assert.equal(response.status, 200);
  assert.equal(((await response.json()) as { data: { id: string } }).data.id, resumeId);
  for (const method of ['GET', 'PUT', 'DELETE']) {
    const denied = await fetch(`${base}/api/resume/${resumeId}`, {
      method, headers: { Cookie: cookie(outsider), 'Content-Type': 'application/json' },
      ...(method === 'PUT' ? { body: JSON.stringify({ title: 'unauthorized', content: {} }) } : {}),
    });
    assert.equal(denied.status, 403, method);
  }
  assert.equal((await prisma.resume.findUnique({ where: { id: resumeId } })).title, 'Integration fixture');
});

test('soft-deleted resumes cannot be read or updated', async () => {
  await prisma.resume.update({ where: { id: resumeId }, data: { is_deleted: true } });
  for (const method of ['GET', 'PUT', 'DELETE']) {
    const response = await fetch(`${base}/api/resume/${resumeId}`, {
      method, headers: { Cookie: cookie(owner), 'Content-Type': 'application/json' },
      ...(method === 'PUT' ? { body: JSON.stringify({ title: 'deleted update', content: {} }) } : {}),
    });
    assert.equal(response.status, 404, method);
  }
});

test('workbench sessions enforce owner, resume scope, deletion and interview separation without model calls', async () => {
  const resource = await prisma.resume.create({ data: { user_id: owner, title: 'Workbench fixture', content: {} } });
  const call = (path: string, method = 'GET', userId = owner, data?: unknown) => fetch(`${base}/api/ai/workbench/sessions${path}`, {
    method, headers: { Cookie: cookie(userId), 'Content-Type': 'application/json' },
    ...(data ? { body: JSON.stringify(data) } : {}),
  });
  const created = await call('', 'POST', owner, { resumeId: resource.id });
  assert.equal(created.status, 200);
  const session = ((await created.json()) as { data: { id: string } }).data;
  assert.equal((await call(`/${session.id}`, 'GET', outsider)).status, 404);
  assert.equal((await call(`/${session.id}`, 'DELETE', outsider)).status, 404);
  assert.equal((await call('', 'POST', outsider, { resumeId: resource.id })).status, 404);
  assert.equal(((await (await call('')).json()) as { data: unknown[] }).data.length, 0);
  assert.equal(((await (await call(`?resumeId=${resource.id}`)).json()) as { data: unknown[] }).data.length, 1);
  const denied = await call(`/${session.id}/messages/stream`, 'POST', outsider, { requestId: randomUUID(), text: 'no model call' });
  assert.equal(denied.status, 404);
  const interview = await prisma.chatSession.create({ data: { user_id: owner, resume_id: resource.id, title: 'fixture', session_type: 'interview' } });
  assert.equal((await call(`/${interview.id}`)).status, 404);
  await prisma.resume.update({ where: { id: resource.id }, data: { is_deleted: true } });
  assert.equal((await call(`/${session.id}`)).status, 404);
  await prisma.resume.update({ where: { id: resource.id }, data: { is_deleted: false } });
  assert.equal((await call(`/${session.id}`, 'DELETE')).status, 200);
  assert.equal((await call(`/${session.id}`)).status, 404);
});
