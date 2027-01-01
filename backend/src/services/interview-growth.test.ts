import assert from 'node:assert/strict';
import test from 'node:test';
import { comparisonKey, evaluationVersion, personalizePlan, scoringVersion } from './interview-growth';
import { exercise, moveExercise, practiceHint, practiceStages, trainingPlans, type Practice } from '../ai/agents/interview/coaching-turn';

import { practiceCounts } from '../repositories/interview-session.repository';

test('提示和反馈重答不计入独立初答，同一次作答只归一类', () => {
  assert.deepEqual(practiceCounts([
    { retry: false }, { retry: false, hint: '提示' }, { retry: true }, { retry: true, hint: '提示' },
  ]), { independent: 1, hinted: 1, retries: 2 });
});

const report = {
  reportVersion: 'interview-report-v4-main-group', rubricVersion: 'rubric',
  interviewContext: { jobProfile: null },
  evaluationAudit: { rubricVersion: 'rubric', modelVersion: 'model', promptVersion: evaluationVersion, scoring: scoringVersion },
  dimensionScores: ['a', 'b'].map((key, index) => ({ key, score: 80 - index * 10, questionCount: 1, evidence: [{ questionId: key }] })),
};

test('同岗同口径才可比较，版本缺失时不推测', () => {
  const key = comparisonKey('开发', report);
  assert.ok(key);
  assert.equal(comparisonKey('开发', {}), undefined);
  assert.notEqual(comparisonKey('测试', report), key);
  for (const field of Object.keys(report.evaluationAudit)) {
    assert.notEqual(comparisonKey('开发', { ...report, evaluationAudit: { ...report.evaluationAudit, [field]: 'new' } }), key);
  }
  const job = (version: number) => comparisonKey('开发', { ...report, interviewContext: { jobProfile: { id: 'job', version } } });
  assert.notEqual(job(1), job(2));
  assert.notEqual(job(1), key);
});

test('关闭时不查询历史，去重且样本充分时仅调整现有优先级', async () => {
  const session = {
    targetPosition: '开发', rubricSnapshot: { version: 'rubric', dimensions: [], mode: 'general' as const },
    jobProfileSnapshot: null,
    interviewPlan: ['a', 'b'].map(key => ({ dimensionKey: key, dimensionLabel: key, topic: key, count: 1, askedCount: 0, priority: 3 })),
  };
  const before = structuredClone(session);
  await personalizePlan(false, session, 'model', async () => assert.fail('不应查询'));
  const row = { id: '1', report };
  await personalizePlan(true, session, 'model', async () => [row, row]);
  await personalizePlan(true, session, 'other', async () => [row, { ...row, id: '2' }]);
  assert.deepEqual(session, before);
  const result = await personalizePlan(true, session, 'model', async () => [row, { ...row, id: '2' }]);
  assert.deepEqual(result, { resultIds: ['1', '2'], focus: 'b' });
  before.interviewPlan[1].priority++;
  assert.deepEqual(session, before);
});

test('计划换题不消耗下一阶段，恢复后提示仍对应题目', () => {
  const p: Practice = { goal: '取舍', exercise: 0, order: [...trainingPlans.decisions], actions: [], attempts: [] };
  assert.match(exercise(p).content, /方案/);
  for (let i = 0; i < 3; i++) {
    moveExercise(p, true);
    p.actions.push({ actionId: String(i), questionId: String(i), action: 'replace' });
  }
  assert.deepEqual(practiceStages(p), ['应对阻力', '资源约束', '反思改进']);
  const restored = structuredClone(p);
  moveExercise(restored, false);
  assert.match(exercise(restored).content, /资源减半/);
  assert.match(practiceHint(restored), /不能妥协/);
  moveExercise(restored, false);
  assert.match(exercise(restored).content, /重来/);
});
