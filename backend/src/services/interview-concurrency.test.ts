import test from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../database/prisma';
import { createInitialInterviewState } from '../ai/graphs/interview.graph';
import { InterviewStreamPublisher } from '../ai/streaming/interview-stream.publisher';
import { saveInterviewState } from '../repositories/interview-session.repository';
import { runInterviewStream } from './interview-stream.service';
import {
  finishInterview, generateInterviewNextQuestion, getActiveInterviewSession,
  retryInterviewNode, retryInterviewReport, submitAnswer,
} from './interview.service';

test('旧流程拒绝新版和未知版本，流式、恢复与报告重试均不能绕过检查', async t => {
  const state = createInitialInterviewState('r', {}, 'dev', 3, 'fixed', 'u').session;
  let summary = '';
  const session = prisma.chatSession;
  const result = prisma.interviewResult;
  const find = session.findFirst;
  const findResult = result.findFirst;
  const update = session.updateMany;
  t.after(() => {
    session.findFirst = find;
    result.findFirst = findResult;
    session.updateMany = update;
  });
  session.findFirst = async () => ({ summary });
  result.findFirst = async () => ({ session_id: 's', status: 'failed' });
  session.updateMany = async () => assert.fail('不得修改会话');
  for (const graphVersion of ['main-v2', 'unknown', null]) {
    summary = JSON.stringify({ ...state, graphVersion });
    await assert.rejects(submitAnswer('u', 's', '回答', 'key'), /STATE_CONFLICT/);
    await assert.rejects(generateInterviewNextQuestion('u', 's'), /STATE_CONFLICT/);
    await assert.rejects(getActiveInterviewSession('u', 's'), /STATE_CONFLICT/);
    await assert.rejects(finishInterview('u', 's'), /STATE_CONFLICT/);
    await assert.rejects(retryInterviewReport('u', 'r'), /STATE_CONFLICT/);
    await assert.rejects(retryInterviewNode('u', 'r', 'batch_evaluation', 'hash'), /STATE_CONFLICT/);
    await assert.rejects(saveInterviewState('s', state, summary), /STATE_CONFLICT/);
    for (const operation of ['next_question', 'finish'] as const) {
      const frames: string[] = [];
      const publisher = new InterviewStreamPublisher({
        write: (frame: string) => frames.push(frame),
      } as any, 'run', operation);
      await runInterviewStream('u', { operation, sessionId: 's' }, publisher);
      assert.match(frames.at(-1)!, /"code":"SESSION_CONFLICT"/);
      assert.match(frames.at(-1)!, /"retryable":false/);
      assert.doesNotMatch(frames.join(''), /result.committed/);
    }
  }
  summary = JSON.stringify(state);
  assert.equal((await getActiveInterviewSession('u', 's')).currentQuestion?.id, state.questions[0].id);
});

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
