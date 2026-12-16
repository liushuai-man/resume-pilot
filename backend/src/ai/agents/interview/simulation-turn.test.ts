import assert from 'node:assert/strict';
import test from 'node:test';
import { askSimulationQuestion } from './simulation-turn';

test('快速面试按风格与最近回答调整追问，预算始终优先', async t => {
  const saved = process.env.INTERVIEW_DETAILED_NEXT_QUESTION;
  process.env.INTERVIEW_DETAILED_NEXT_QUESTION = 'false';
  t.after(() => {
    if (saved === undefined) delete process.env.INTERVIEW_DETAILED_NEXT_QUESTION;
    else process.env.INTERVIEW_DETAILED_NEXT_QUESTION = saved;
  });
  const input = { mainIndex: 1, position: '开发', resumeExcerpt: '', currentTopic: '项目', question: '为什么？',
    topic: '性能', answer: '我们优化了首页加载过程，通过拆分组件、延后非关键请求和调整静态资源缓存策略，显著提升了性能。',
    canFollowUp: true, shouldFinish: false, recentShortAnswers: 0 };
  assert.equal((await askSimulationQuestion('u', { ...input, style: 'direct' })).action, 'followup');
  assert.equal((await askSimulationQuestion('u', { ...input, style: 'patient' })).action, 'next');
  const brief = { ...input, answer: '优化过', recentShortAnswers: 2, style: 'patient' as const };
  assert.deepEqual(await askSimulationQuestion('u', brief), {
    action: 'followup', content: '可以慢慢想，你亲自处理的部分是哪一步？',
  });
  assert.equal((await askSimulationQuestion('u', { ...brief, canFollowUp: false })).action, 'next');
});
