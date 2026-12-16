import assert from 'node:assert/strict';
import test from 'node:test';
import { prisma } from '../../database/prisma';
import { createInitialInterviewState } from './interview.graph';
import { createSessionGraph, type SessionV2 } from './interview-session.graph';
import { mainProgress, type TurnGenerators } from './interview-turn.graph';

function initial(mode: SessionV2['mode'] = 'simulation'): SessionV2 {
  return {
    ...createInitialInterviewState('r', {}, 'dev', 3, 'fixed', 'u').session,
    graphVersion: 'main-v2', revision: 0, mode, phase: 'awaiting_answer', skipped: [],
    activeSince: Date.now(), elapsedMs: 0,
    interviewPlan: [{ dimensionKey: 'technical', dimensionLabel: '技术', topic: '性能',
      priority: 3, count: 2, askedCount: 0 }],
  };
}

const generators: TurnGenerators = {
  ask: async () => ({ action: 'followup', content: '请给出具体证据。' }),
  coach: async () => '补充验证过程。',
};

// Use the real repository serialization and CAS, with only Prisma IO replaced.
function fixture(state = initial()) {
  let summary = JSON.stringify(state);
  let failAt = 0;
  let writes = 0;
  const table = prisma.chatSession;
  const find = table.findFirst;
  const update = table.updateMany;
  const transaction = prisma.$transaction;
  prisma.$transaction = (run: (tx: unknown) => Promise<boolean>) =>
    run({ chatSession: table, interviewRun: { updateMany: async () => ({ count: 1 }) } });
  table.findFirst = async ({ where }: any) => {
    assert.equal(where.user_id, 'u');
    assert.equal(where.session_type, 'interview');
    return { summary };
  };
  table.updateMany = async ({ where, data }: any) => {
    if (++writes === failAt) throw new Error('simulated crash');
    if (where.summary !== summary) return { count: 0 };
    summary = data.summary;
    return { count: 1 };
  };
  const read = (): SessionV2 => JSON.parse(summary);
  function command(id: string, skip = false) {
    const current = read();
    return { userId: 'u', sessionId: 's', revision: current.revision, questionId: current.questions[current.currentQuestionIndex].id,
      submissionId: id, action: skip ? 'skip' as const : 'answer' as const, content: skip ? '' : '回答' };
  }
  return {
    read, command, crashAt: (n: number) => { failAt = n; },
    run: async (input: ReturnType<typeof command>, deps = generators) => {
      const parent = createSessionGraph(deps);
      await parent.submit(input);
      return parent.resume('u', 's', input.submissionId);
    },
    restore() { table.findFirst = find; table.updateMany = update; prisma.$transaction = transaction; },
  };
}

test('父图独占计数，追问继承维度，三道主问题最多五次提交，末题直接结束', async t => {
  const f = fixture();
  t.after(f.restore);
  for (let i = 0; i < 5; i++) {
    await f.run(f.command(String(i)));
    if (i === 0) {
      const s = f.read();
      assert.equal(s.questions[1].followUpFrom, s.questions[0].id);
      assert.deepEqual(s.questions[1].dimensionKeys, ['communication']);
      assert.equal(s.interviewPlan[0].askedCount, 0);
    }
  }
  const s = f.read();
  assert.equal(s.phase, 'ready_to_finish');
  assert.equal(s.interviewPlan[0].askedCount, 2);
  assert.deepEqual(mainProgress(s, []), { mainIndex: 3, followUpsUsed: 2, shouldFinish: true });
});

test('跳过不追问，陪练只返回反馈', async () => {
  const f = fixture();
  try {
    await f.run(f.command('skip', true));
    assert.equal(f.read().questions[1].type, 'technical');
    assert.equal(f.read().skipped.length, 1);
  } finally { f.restore(); }
  const coach = fixture(initial('coaching'));
  try {
    await coach.run(coach.command('practice'), { ...generators, ask: async () => assert.fail() });
    assert.equal(coach.read().phase, 'reviewing');
    assert.equal(coach.read().feedback, '补充验证过程。');
    assert.equal(coach.read().questions.length, 1);
  } finally { coach.restore(); }
});

test('A 后生成失败，B 后提交失败，重新编译父图恢复，C 后重放不重复生成', async t => {
  const f = fixture();
  t.after(f.restore);
  const input = f.command('key');
  let calls = 0;
  const deps: TurnGenerators = { ...generators, ask: async ctx => {
    if (++calls === 1) throw new Error('model offline');
    return generators.ask(ctx);
  } };
  const parent = createSessionGraph(deps);
  const ack = await parent.submit(input);
  assert.deepEqual(ack, { submissionId: 'key', questionId: input.questionId, phase: 'awaiting_next', revision: 1, duplicate: false });
  assert.equal(calls, 0);
  await assert.rejects(parent.resume('u', 's', 'wrong'), /CONFLICT/);
  await assert.rejects(parent.resume('u', 's', ack.submissionId), /model offline/);
  assert.equal(f.read().answers.length, 1);
  f.crashAt(6);
  await assert.rejects(createSessionGraph(deps).resume('u', 's'), /simulated crash/);
  assert.equal(f.read().turnCheckpoint?.decision?.action, 'followup');
  await createSessionGraph(deps).resume('u', 's');
  const committed = f.read();
  assert.deepEqual(await createSessionGraph(deps).resume('u', 's'), committed);
  await f.run(input, deps);
  assert.equal(calls, 2);
  assert.deepEqual(f.read(), committed);
  assert.equal(committed.questions.length, 2);
  assert.equal(committed.answers.length, 1);
  await assert.rejects(f.run({ ...input, content: '改写' }), /CONFLICT/);
});

test('迟到的同键回答只返回原回执，不触发新一轮决策', async t => {
  const f = fixture();
  t.after(f.restore);
  const first = f.command('a');
  await f.run(first);
  const parent = createSessionGraph(generators);
  await parent.submit(f.command('b'));
  const before = f.read();
  assert.deepEqual(await parent.submit(first), {
    questionId: first.questionId, submissionId: 'a', duplicate: true, phase: 'awaiting_next', revision: before.revision,
  });
  await assert.rejects(parent.resume('u', 's', 'a'), /CONFLICT/);
  assert.deepEqual(f.read(), before);
});

test('两个独立父图并发恢复只调用一次生成器', async t => {
  const f = fixture();
  t.after(f.restore);
  let calls = 0;
  const deps: TurnGenerators = { ...generators, ask: async input => {
    calls++;
    return generators.ask(input);
  } };
  const parent = createSessionGraph(deps);
  const input = f.command('same');
  const acks = await Promise.all([parent.submit(input), createSessionGraph(deps).submit(input)]);
  assert.equal(acks.filter(a => a.duplicate).length, 1);
  const results = await Promise.allSettled([parent.resume('u', 's'), createSessionGraph(deps).resume('u', 's')]);
  assert.ok(results.some(r => r.status === 'fulfilled'));
  assert.equal(calls, 1);
  assert.equal(f.read().questions.length, 2);
});

test('租约超时后可接管，迟到的候选不能覆盖新结果', async t => {
  const f = fixture();
  t.after(f.restore);
  let release!: () => void;
  let notify!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  const started = new Promise<void>(resolve => { notify = resolve; });
  const slow = createSessionGraph({ ...generators, ask: async () => {
    notify();
    await wait;
    return { action: 'next', content: '旧候选' };
  } });
  await slow.submit(f.command('a'));
  const late = slow.resume('u', 's');
  await started;
  const parent = createSessionGraph(generators);
  await assert.rejects(parent.resume('u', 's'), /ALREADY_RUNNING/);
  const until = f.read().turnCheckpoint!.lease!.until;
  const clock = t.mock.method(Date, 'now', () => until + 1);
  await parent.resume('u', 's');
  clock.mock.restore();
  release();
  await assert.rejects(late, /CONFLICT/);
  assert.equal(f.read().questions.at(-1)?.type, 'followup');
  assert.equal(f.read().answers.length, 1);
});

test('恢复时拒绝其他模式的候选，不提交错配的回合', async t => {
  const s = initial();
  s.phase = 'awaiting_next';
  s.currentQuestionIndex = 1;
  s.answers.push({ questionId: s.questions[0].id, submissionId: 'key', content: '回答' });
  s.turnCheckpoint = { version: 1, mode: 'coaching', submissionId: 'key',
    decision: { action: 'feedback', content: '提示' } };
  const f = fixture(s);
  t.after(f.restore);
  await assert.rejects(createSessionGraph(generators).resume('u', 's'), /CONFLICT/);
  assert.equal(f.read().questions.length, 1);
});

test('五道主问题用尽两次追问后只能转题', async t => {
  const s = initial();
  s.maxQuestions = 5;
  const f = fixture(s);
  t.after(f.restore);
  for (let i = 0; i < 5; i++) await f.run(f.command(String(i)));
  assert.equal(f.read().questions.at(-1)?.type, 'technical');
  assert.equal(f.read().askedQuestionTypes.followup, 2);
});

test('同题并发只提交一次，迟到回答不能绑定新题', async t => {
  const f = fixture();
  t.after(f.restore);
  const a = f.command('a');
  const b = f.command('b');
  const results = await Promise.allSettled([f.run(a), f.run(b)]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  await assert.rejects(f.run({ ...a, submissionId: 'late' }), /CONFLICT/);
  assert.equal(f.read().answers.length, 1);
  assert.equal(f.read().questions.length, 2);
});

test('未知版本拒写，旧场仍由旧入口处理', async () => {
  for (const version of [undefined, 'future']) {
    const f = fixture({ ...initial(), graphVersion: version } as SessionV2);
    try {
      await assert.rejects(f.run(f.command('unknown')), /CONFLICT/);
      assert.equal(f.read().answers.length, 0);
    } finally { f.restore(); }
  }
});

test('自适应按主问题有效证据判断，缺少维度时第八题不强制结束', () => {
  const s = initial();
  s.minQuestions = 5;
  s.maxQuestions = 10;
  s.questionCountMode = 'adaptive';
  s.interviewPlan = [];
  s.questions = Array.from({ length: 10 }, (_, i) => ({ ...s.questions[0], id: String(i) }));
  for (let i = 0; i < 10; i++) {
    s.answers.push({ questionId: String(i), content: '答'.repeat(40) });
    assert.equal(mainProgress(s, []).shouldFinish, i === 9);
    if (i === 4) {
      s.questions[4].dimensionKeys = ['technical', 'project'];
      assert.equal(mainProgress(s, []).shouldFinish, true);
      assert.equal(mainProgress(s, ['4']).shouldFinish, false);
      s.questions[4].dimensionKeys = ['communication'];
    }
  }
});
