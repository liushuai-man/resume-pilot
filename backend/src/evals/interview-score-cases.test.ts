import assert from 'node:assert/strict';
import test from 'node:test';
import { buildInterviewReport } from '../ai/agents/interview/report-builder';
import { compareScores, explained, strong } from './interview-score-cases';

test('同题补充解释保留原量化事实，区分排序改善和绝对分数门槛', () => {
  assert.ok(explained.startsWith(strong));
  assert.deepEqual(compareScores({ total: 22 }, { total: 67, technical: 6 }, { total: 85, technical: 9 }), {
    weakCeiling: true, quantifiedFloor: false, ordered: true, technicalGain: true,
  });
});

test('技术深度缺失、持平或总分倒挂时不能认定解释带来改善', () => {
  const b = { total: 70, technical: 7 };
  assert.equal(compareScores({ total: 50 }, b, { total: 85 }).technicalGain, false);
  assert.equal(compareScores({ total: 50 }, b, { total: 85, technical: 7 }).technicalGain, false);
  assert.equal(compareScores({ total: 50 }, b, { total: 69, technical: 8 }).ordered, false);
});

test('历史量化样例按四维原权重计算为 67，单题总分不覆盖维度证据', () => {
  const keys = ['technical_depth', 'project_articulation', 'communication', 'problem_solving'] as const;
  const report = buildInterviewReport(
    [{ id: 'q1', content: '查询优化', dimensionKeys: ['technical_depth', 'project_articulation'], section: '项目', sectionKey: 'projects' }],
    [{ questionId: 'q1', content: strong }],
    [{ questionId: 'q1', score: 7, feedback: '缺少列序依据',
      dimensionEvaluations: keys.map((key, i) => ({ key, score: i ? 7 : 6, rationale: '执行计划和同条件压测' })) }],
    { mode: 'general', version: 'interview-rubric-v2-four-dimensions',
      dimensions: keys.map((key, i) => ({ key, label: key, weight: [0.3, 0.25, 0.2, 0.25][i] })) },
    { skills: {}, overallLevel: 0 }, 'main-group');
  assert.equal(report.overallScore, 67);
});
