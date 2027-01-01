import test from 'node:test';
import assert from 'node:assert/strict';
import { structuredOutput } from './structured-output';

test('截断、无效 JSON 或字段校验失败时只重新生成一次', async () => {
  for (const first of [
    { content: '42', response_metadata: { finish_reason: 'length' } },
    { content: '{' }, { content: 'null' }, { content: '' },
  ]) {
    let calls = 0;
    const result = await structuredOutput(async () => calls++ ? { content: '7' } : first, text => {
      const score = JSON.parse(text);
      if (typeof score !== 'number') throw new Error('invalid');
      return score;
    });
    assert.equal(result, 7);
    assert.equal(calls, 2);
  }
});

test('持续截断明确失败，传输异常和禁用重试时不额外请求', async () => {
  let calls = 0;
  const truncated = async () => {
    calls++;
    return { content: '', response_metadata: { finish_reason: 'length' } };
  };
  await assert.rejects(structuredOutput(truncated, JSON.parse), /TRUNCATED/);
  assert.equal(calls, 2);
  await assert.rejects(structuredOutput(truncated, JSON.parse, false), /TRUNCATED/);
  assert.equal(calls, 3);
  await assert.rejects(structuredOutput(async () => { calls++; throw new Error('offline'); }, JSON.parse), /offline/);
  assert.equal(calls, 4);
});
