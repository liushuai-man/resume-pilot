import test from 'node:test';
import assert from 'node:assert/strict';
import { composeReview } from './simulation-review';

const main = { id: 'a', content: '如何选择方案？', section: '项目', sectionKey: 'project', dimensionKeys: [] };
const follow = { ...main, id: 'b', followUpFrom: 'a', content: '如何验证结果？' };
const answers = [{ questionId: 'a', content: '使用索引' }, { questionId: 'b', content: '耗时降低20%' }];
const evaluations = [
  { questionId: 'a', score: 8, feedback: '', strengths: ['方向明确'], weaknesses: ['缺少对比'] },
  { questionId: 'b', score: 4, feedback: '', weaknesses: ['补充测试环境'] },
];

test('复盘按题号引用回答，同组仅保留优先练习项，忽略无评价题且不改评分', () => {
  const original = structuredClone(evaluations);
  const review = composeReview([main, follow, { ...main, id: 'c' }], [...answers].reverse(), evaluations, '电话 123 耗时降低30%');
  assert.deepEqual(review.impressions.map(i => i.quote), ['使用索引', '耗时降低20%']);
  assert.deepEqual(review.plan.map(p => p.questionId), ['b']);
  assert.match(review.plan[0].goal, /测试环境/);
  assert.equal(review.items.length, 2);
  assert.match(review.items[0].outline, /方案/);
  assert.match(review.items[1].outline, /基线/);
  assert.deepEqual(review.items[1].checks, [{ resumeQuote: '耗时降低30%', answerQuote: '耗时降低20%' }]);
  assert.deepEqual(evaluations, original);
});

test('相同数值、单位不同、多个候选或无证据时不提示数字冲突', () => {
  for (const resume of ['', '耗时降低20.0％', '耗时降低30秒', '耗时降低10% 和 耗时降低30%', '成本降低30%']) {
    assert.deepEqual(composeReview([follow], answers, evaluations, resume).items[0].checks, []);
  }
  const empty = composeReview([main], [], evaluations, '');
  assert.deepEqual([empty.items, empty.plan, empty.impressions], [[], [], []]);
});
