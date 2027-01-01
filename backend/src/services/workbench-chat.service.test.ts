import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createWorkbenchChatService } from './workbench-chat.service';
import type { AIChatRequest } from '../ai/types/chat.types';

function fixture(invoke = async (_request: AIChatRequest, delta: (text: string) => void) => { delta('answer'); return 'answer'; }) {
  const sessions: any[] = [];
  const messages: any[] = [];
  const resumes = [{ id: 'resume-a', user_id: 'a', content: { evidence: 'server content' }, is_deleted: false }];
  const matches = (row: any, where: any): boolean => Object.entries(where).every(([key, value]: [string, any]) => {
    if (key === 'NOT') return !row.id.startsWith(value.id.startsWith);
    if (value?.in) return value.in.includes(row[key]);
    if (value?.path) return row[key][value.path[0]] === value.equals;
    return row[key] === value;
  });
  const update = (rows: any[], where: any, data: any) => {
    const row = rows.find((m) => matches(m, where));
    assert.ok(row);
    Object.assign(row, structuredClone(data), { updated_at: new Date() });
    return structuredClone(row);
  };
  const report = {
    reportVersion: 'interview-report-v4-main-group', skipped: ['skip'],
    questions: [{ id: 'q', content: '原题' }, { id: 'f', content: '追问', followUpFrom: 'q' }, { id: 'skip', content: '跳过' }],
    answers: ['q', 'f', 'skip'].map(questionId => ({ questionId, content: questionId + '原答' })),
    questionEvaluations: ['q', 'f', 'skip'].map(questionId => ({ questionId, score: 7, feedback: '评价' })),
  };
  const result = { id: 'result', user_id: 'a', is_deleted: false, status: 'completed', report, review_link: null };
  const db: any = {
    interviewResult: { findFirst: async ({ where: { session, ...where } }: any) => {
      assert.deepEqual(session, { user_id: where.user_id, is_deleted: false, session_type: 'interview' });
      return matches(result, where) ? structuredClone(result) : null;
    } },
    interviewReviewLink: { create: async ({ data }: any) => { result.review_link = data; } },
    $queryRawUnsafe: async () => [],
    resume: { findFirst: async ({ where }: any) => resumes.find((r) => matches(r, where)) },
    jobProfile: { findFirst: async ({ where }: any) => {
      assert.deepEqual(where.job_description, { user_id: where.user_id, is_deleted: false });
      return matches({ id: 'profile-a', user_id: 'a', status: 'confirmed', job_description_id: 'job-a' }, { ...where, job_description: undefined })
        ? { job_title: '前端开发', version: 2, job_description: { raw_text: '岗位职责' } }
        : null;
    } },
    chatSession: {
      findFirst: async ({ where }: any) => structuredClone(sessions.find((r) => matches(r, where))),
      create: async ({ data }: any) => { const row = { ...data, is_deleted: false }; sessions.push(row); return row; },
      findMany: async ({ where }: any) => sessions.filter((r) => matches(r, where)),
      update: async ({ where, data }: any) => update(sessions, where, data),
    },
    chatMessage: {
      findMany: async ({ where }: any) => structuredClone(messages.filter((r) => matches(r, where))),
      findFirst: async ({ where }: any) => structuredClone(messages.find((r) => matches(r, where))),
      findUnique: async ({ where }: any) => structuredClone(messages.find((r) => matches(r, where))),
      create: async ({ data }: any) => { messages.push({ ...structuredClone(data), is_deleted: false, created_at: new Date(), updated_at: new Date() }); },
      update: async ({ where, data }: any) => update(messages, where, data),
      updateMany: async ({ where, data }: any) => { for (const row of messages.filter((m) => matches(m, where))) Object.assign(row, structuredClone(data)); },
      upsert: async ({ where, create, update: data }: any) => messages.some((m) => matches(m, where)) ? update(messages, where, data) : db.chatMessage.create({ data: create }),
    },
    jobMatchAnalysis: { findFirst: async ({ where }: any) => {
      assert.deepEqual(where.job_profile, { job_description_id: 'job-a', user_id: 'a', job_description: { is_deleted: false } });
      return where.id === 'match-a' && where.user_id === 'a' && where.resume_id === 'resume-a'
        ? { job_profile_id: 'profile-a', requirements: [{}] }
        : null;
    } },
    aiMemory: { deleteMany: async () => undefined },
    $transaction: async (fn: any) => fn(db),
  };
  return { result, service: createWorkbenchChatService(db, invoke), sessions, messages, resumes };
}

test('sessions isolate owners, resumes, general chat and interview types', async () => {
  const { service, sessions, resumes } = fixture();
  const general = await service.create('a');
  const resume = await service.create('a', 'resume-a');
  await assert.rejects(service.create('b', 'resume-a'), /无权/);
  await assert.rejects(service.detail('b', general.id), /无权/);
  assert.deepEqual((await service.list('a')).map((s: any) => s.id), [general.id]);
  assert.deepEqual((await service.list('a', 'resume-a')).map((s: any) => s.id), [resume.id]);
  sessions.push({ ...general, id: 'interview', session_type: 'interview' });
  await assert.rejects(service.detail('a', 'interview'), /无权/);
  resumes[0].is_deleted = true;
  await assert.rejects(service.detail('a', resume.id), /无权/);
});

test('completed request replays once, rejects changed input and loads authoritative context', async () => {
  let calls = 0;
  const { service } = fixture(async (request) => {
    calls++;
    assert.deepEqual(request.resumeContent, { evidence: 'server content' });
    assert.deepEqual(request.messages, [{ role: 'user', content: 'question' }]);
    return 'answer';
  });
  const session = await service.create('a', 'resume-a');
  assert.equal(await service.send('a', session.id, 'request', 'question', () => {}), 'answer');
  assert.equal(await service.send('a', session.id, 'request', 'question', () => {}), 'answer');
  await assert.rejects(service.send('a', session.id, 'request', 'changed', () => {}), /不能修改/);
  assert.equal(calls, 1);
  assert.deepEqual((await service.detail('a', session.id)).messages.map((m: any) => m.role), ['user', 'assistant']);
});

test('failed turn persists partial output and same request retries without duplicate messages', async () => {
  let calls = 0;
  const { service } = fixture(async (_request, delta) => { if (++calls === 1) { delta('partial'); throw new Error('offline'); } return 'recovered'; });
  const session = await service.create('a');
  await assert.rejects(service.send('a', session.id, 'request', 'question', () => {}), /offline/);
  const failed = (await service.detail('a', session.id)).messages.at(-1);
  assert.ok(failed);
  assert.equal(failed.status, 'failed'); assert.equal(failed.content, 'partial');
  assert.equal(await service.send('a', session.id, 'request', 'question', () => {}), 'recovered');
  assert.equal((await service.detail('a', session.id)).messages.length, 2);
});

test('job material is loaded from an owned confirmed profile and bound to the request', async () => {
  const scope = { jobId: 'job-a', jobProfileId: 'profile-a' };
  const { service } = fixture(async (request) => {
    assert.deepEqual(request.jobContext, { title: '前端开发', version: 2, text: '岗位职责' });
    return 'answer';
  });
  const session = await service.create('a');
  const other = await service.create('b');
  await assert.rejects(service.send('b', other.id, 'request', 'question', () => {}, scope), /不可用/);
  await assert.rejects(service.send('a', session.id, 'request', 'question', () => {}, { ...scope, jobId: 'wrong-job' }), /不可用/);
  assert.equal(await service.send('a', session.id, 'request', 'question', () => {}, scope), 'answer');
  await assert.rejects(service.send('a', session.id, 'request', 'question', () => {}), /不能修改/);
  assert.deepEqual((await service.detail('a', session.id)).messages[0].jobScope, scope);
});

test('review draft is scoped to the account and analysis and stays out of chat history', async () => {
  const { service } = fixture();
  const session = await service.create('a', 'resume-a');
  const general = await service.create('a');
  const draft = { analysisId: 'match-a', jobId: 'job-a', requirementIndex: 0, text: '我的建议' };
  await assert.rejects(service.saveReviewDraft('b', session.id, draft), /无权/);
  await assert.rejects(service.saveReviewDraft('a', general.id, draft), /请选择简历/);
  await assert.rejects(service.saveReviewDraft('a', session.id, { ...draft, requirementIndex: 1 }), /找不到/);
  await service.saveReviewDraft('a', session.id, draft);
  assert.deepEqual(await service.getReviewDraft('a', session.id), { ...draft, jobProfileId: 'profile-a' });
  await assert.rejects(service.getReviewDraft('b', session.id), /无权/);
  assert.deepEqual((await service.detail('a', session.id)).messages, []);
  await service.saveReviewDraft('a', session.id, null);
  assert.equal(await service.getReviewDraft('a', session.id), null);
});

test('overlap is rejected and deletion prevents an in-flight response from committing', async () => {
  let release!: (value: string) => void;
  let entered!: () => void;
  const ready = new Promise<void>((resolve) => { entered = resolve; });
  const { service } = fixture(async () => { entered(); return new Promise<string>((resolve) => { release = resolve; }); });
  const session = await service.create('a');
  const running = service.send('a', session.id, 'first', 'question', () => {});
  await ready;
  await assert.rejects(service.send('a', session.id, 'second', 'other', () => {}), /仍在生成/);
  await service.remove('a', session.id);
  release('late');
  await assert.rejects(running, /无权/);
  await assert.rejects(service.detail('a', session.id), /无权/);
});

test('expired attempt cannot overwrite a successful retry of the same request', async () => {
  let release!: (value: string) => void;
  let entered!: () => void;
  let calls = 0;
  const ready = new Promise<void>((resolve) => { entered = resolve; });
  const { service, messages } = fixture(async () => {
    if (++calls === 1) { entered(); return new Promise<string>((resolve) => { release = resolve; }); }
    return 'new result';
  });
  const session = await service.create('a');
  const old = service.send('a', session.id, 'same-request', 'question', () => {});
  await ready;
  messages.find((m) => m.role === 'assistant').updated_at = new Date(Date.now() - 6 * 60 * 1000);
  assert.equal((await service.detail('a', session.id)).messages[1].status, 'failed');
  assert.equal(await service.send('a', session.id, 'same-request', 'question', () => {}), 'new result');
  release('old result');
  await assert.rejects(old, /过期/);
  const restored = await service.detail('a', session.id);
  assert.equal(restored.messages.length, 2);
  assert.equal(restored.messages[1].content, 'new result');
  assert.equal(restored.messages[1].status, 'done');
});

test('复盘复用通用会话，按题隔离、重答独立，删除后禁止读取和重放', async () => {
  const calls: AIChatRequest[] = [];
  const { service, result, sessions } = fixture(async request => {
    calls.push(request);
    return '对比反馈';
  });
  const original = structuredClone(result.report);
  const main = { resultId: 'result', questionId: 'q', mode: 'discuss' as const };
  const follow = { ...main, questionId: 'f' };
  const retry = { ...follow, mode: 'retry' as const };
  await assert.rejects(service.openReview('b', main), /无权/);
  await assert.rejects(service.openReview('a', { ...main, questionId: 'skip' }), /无权/);
  const { id } = await service.openReview('a', main);
  assert.equal((await service.openReview('a', follow)).id, id);
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0].session_type, 'workbench_general');
  assert.equal((await service.list('a')).length, 0);
  await assert.rejects(service.detail('a', id), /面试报告/);
  await assert.rejects(service.detail('b', id, main), /无权/);
  const send = (n: string, scope: typeof main | typeof retry) =>
    service.send('a', id, n, '我的消息', () => {}, undefined, scope);
  await send('1', main);
  await assert.rejects(send('1', follow), /同一请求/);
  await send('2', follow);
  await send('3', retry);
  await send('3', retry);
  await send('4', follow);
  assert.deepEqual(calls.map(c => c.messages.length), [1, 1, 1, 5]);
  assert.equal(calls[2].interviewReview?.parent, '原题');
  assert.equal(calls[2].interviewReview?.answer, 'f原答');
  assert.equal(calls[2].interviewReview?.mode, 'retry');
  assert.equal((await service.detail('a', id, main)).messages.length, 2);
  assert.equal((await service.detail('a', id, follow)).messages[3].review?.mode, 'retry');
  assert.deepEqual(result.report, original);
  result.is_deleted = true;
  await assert.rejects(service.detail('a', id, follow), /无权/);
  await assert.rejects(send('3', retry), /无权/);
  await assert.rejects(service.openReview('a', main), /无权/);
});

test('复盘生成期间来源被删除，不向客户端输出模型内容', async () => {
  const { service, result } = fixture(async (_request, delta) => {
    delta('未发布的反馈');
    result.is_deleted = true;
    return '未发布的反馈';
  });
  const scope = { resultId: 'result', questionId: 'q', mode: 'retry' as const };
  const { id } = await service.openReview('a', scope);
  const chunks: string[] = [];
  await assert.rejects(service.send('a', id, '1', '重答', chunk => chunks.push(chunk), undefined, scope), /无权/);
  assert.deepEqual(chunks, []);
});
