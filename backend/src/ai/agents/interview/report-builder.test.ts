import test from 'node:test';
import assert from 'node:assert/strict';
import { buildInterviewReport } from './report-builder';

const questions: any[] = [
  { id: 'q1', dimensionKeys: ['technical'] },
  { id: 'q2', dimensionKeys: ['project'] },
];
const evaluations: any[] = [
  { questionId: 'q1', score: 8, strengths: ['准确'], weaknesses: [], knowledgeGap: [] },
  { questionId: 'q2', score: 6, strengths: [], weaknesses: ['证据不足'], knowledgeGap: ['量化结果'], followUpSuggestion: '补充项目结果' },
];
const rubric: any = { version: 'v1', mode: 'general', dimensions: [
  { key: 'technical', label: '技术', weight: 0.6 }, { key: 'project', label: '项目', weight: 0.4 },
] };

test('按冻结 Rubric 确定性聚合总分和维度分', () => {
  const report = buildInterviewReport(questions, [], evaluations, rubric, { skills: {}, overallLevel: 0 });
  assert.equal(report.overallScore, 72);
  assert.deepEqual(report.dimensionScores.map((item) => item.score), [80, 60]);
  assert.equal(report.reportVersion, 'interview-report-v3-four-dimensions-evidence');
});

test('没有覆盖的维度不稀释已评价维度', () => {
  const extended = { ...rubric, dimensions: [...rubric.dimensions, { key: 'communication', label: '表达', weight: 0.5 }] };
  const report = buildInterviewReport(questions, [], evaluations, extended, { skills: {}, overallLevel: 0 });
  assert.equal(report.overallScore, 72);
});

test('追问只补充主问题证据，旧评分按逐题口径保留', () => {
  const items = [
    { ...questions[0], id: 'a' }, { ...questions[0], id: 'b', followUpFrom: 'a' },
    { ...questions[0], id: 'c' },
  ];
  const scores = items.map((q, i) => ({ ...evaluations[0], questionId: q.id, score: [10, 8, 3][i] }));
  const profile = { skills: {}, overallLevel: 0 };
  const report = buildInterviewReport(items, [], scores, rubric, profile, 'main-group');
  assert.equal(report.overallScore, 60);
  assert.equal(report.dimensionScores[0].questionCount, 2);
  assert.equal(report.dimensionScores[0].evidence.length, 3);
  assert.equal(buildInterviewReport(items, [], scores, rubric, profile).overallScore, 70);
});
