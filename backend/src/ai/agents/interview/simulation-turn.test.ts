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

test('文字实战按证据缺口提问，充分回答与预算上限优先', async t => {
  const saved = process.env.INTERVIEW_DETAILED_NEXT_QUESTION;
  process.env.INTERVIEW_DETAILED_NEXT_QUESTION = 'false';
  t.after(() => {
    if (saved === undefined) delete process.env.INTERVIEW_DETAILED_NEXT_QUESTION;
    else process.env.INTERVIEW_DETAILED_NEXT_QUESTION = saved;
  });
  const input = { mainIndex: 1, position: '开发', resumeExcerpt: '', currentTopic: '项目', question: '成果如何？',
    topic: '协作', canFollowUp: true, shouldFinish: false, recentShortAnswers: 1 };
  const ask = (answer: string, extra = {}) => askSimulationQuestion('u', { ...input, answer, ...extra });
  for (const [answer, previous, pattern] of [
    ['整个项目大家都非常努力，经过不断的反复尝试和持续的共同努力，我们最终取得了非常显著的提升。', '', /核对/],
    ['我没有参与开发', '我负责开发', /环节/],
    ['我通过缓存将耗时从20ms降低到50ms', '', /数值/],
    ['延迟下降50%', '', /哪一步/],
  ] as const) {
    const result = await ask(answer, { previousTopicAnswer: previous });
    assert.ok(result.action === 'followup');
    assert.match(result.content, pattern);
    assert.equal((await ask(answer, { previousTopicAnswer: previous, canFollowUp: false })).action, 'next');
    assert.equal((await ask(answer, { previousTopicAnswer: previous, shouldFinish: true })).action, 'finish');
  }
  const brief = '增加索引，查询从50ms降到20ms';
  assert.equal((await ask(brief)).action, 'next');
  assert.equal((await ask(brief, { turnPromptVersion: 'interview-simulation-turn-v2-persona' })).action, 'followup');
});
