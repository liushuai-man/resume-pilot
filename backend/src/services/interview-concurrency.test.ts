import test from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../database/prisma';
import { createInitialInterviewState } from '../ai/graphs/interview.graph';
import { finishInterview, submitAnswer } from './interview.service';

test('同题并发写入保留第一个答案，相同请求允许重放', async () => {
  let summary = JSON.stringify(createInitialInterviewState('r', {}, 'dev', 3, 'fixed', 'u').session);
  const original = prisma.chatSession;
  const find = original.findFirst;
  const update = original.updateMany;
  try {
    original.findFirst = async () => ({ summary });
    original.updateMany = async ({ where, data }: any) => {
      if (where.summary !== summary) return { count: 0 };
      summary = data.summary;
      return { count: 1 };
    };
    const results = await Promise.allSettled(['A', 'B'].map(id => submitAnswer('u', 's', id, id)));
    assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
    assert.match(results.find(r => r.status === 'rejected')?.reason.message, /STATE_CONFLICT/);
    const answers = JSON.parse(summary).answers;
    assert.equal(answers.length, 1);
    const winner = answers[0].submissionId;
    assert.equal((await submitAnswer('u', 's', winner, winner)).duplicate, true);
    await assert.rejects(submitAnswer('u', 's', 'different', winner), /STATE_CONFLICT/);
  } finally {
    original.findFirst = find;
    original.updateMany = update;
  }
});

test('报告已完成后重复请求不再依赖活动会话', async () => {
  const find = prisma.interviewResult.findFirst;
  try {
    prisma.interviewResult.findFirst = async ({ where }: any) => {
      assert.deepEqual(where, { user_id: 'u', session_id: 's', is_deleted: false });
      return { id: 'published', status: 'completed' };
    };
    assert.equal((await finishInterview('u', 's')).id, 'published');
  } finally {
    prisma.interviewResult.findFirst = find;
  }
});
