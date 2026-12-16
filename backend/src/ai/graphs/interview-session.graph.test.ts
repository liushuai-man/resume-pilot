import assert from 'node:assert/strict';
import test from 'node:test';
import { prisma } from '../../database/prisma';
import { createInitialInterviewState } from './interview.graph';
import { createSessionGraph, type SessionV2 } from './interview-session.graph';
import { mainProgress, type TurnGenerators } from './interview-turn.graph';

function initial(mode: SessionV2['mode'] = 'simulation'): SessionV2 {
  return {
    ...createInitialInterviewState('r', {}, 'dev', 3, 'fixed', 'u').session,
    graphVersion: 'main-v2', mode, phase: 'awaiting_answer', skipped: [],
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
    return { userId: 'u', sessionId: 's', questionId: current.questions[current.currentQuestionIndex].id,
      submissionId: id, action: skip ? 'skip' as const : 'answer' as const, content: skip ? '' : '回答' };
  }
  return {
    read, command, crashAt: (n: number) => { failAt = n; },
    run: (input: ReturnType<typeof command>, deps = generators) =>
      createSessionGraph(deps).graph.invoke({ command: input, result: null }),
    restore() { table.findFirst = find; table.updateMany = update; },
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
  await assert.rejects(f.run(input, deps), /model offline/);
  assert.equal(f.read().answers.length, 1);
  f.crashAt(3);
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
