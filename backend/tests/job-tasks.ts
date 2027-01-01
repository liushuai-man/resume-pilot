import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import jwt from 'jsonwebtoken';

const profile = {
  jobTitle: 'Java 后端工程师', confidence: 0.9,
  requiredSkills: [{ name: 'Java', evidence: '熟悉 Java', confidence: 0.9 }],
};
const report = {
  dimensions: ['skillCoverage', 'responsibilityRelevance', 'keywordEvidence', 'seniorityFit']
    .map((key, i) => ({ key, score: [30, 25, 15, 5][i], confidence: 0.9, reason: '测试维度' })),
  requirements: [{
    requirementId: 'required_skill:0', status: 'matched', confidence: 0.9, reason: '有使用场景',
    resumeFieldId: 'experience:e1:description', resumeEvidence: 'Java',
  }],
  overallConfidence: 0.9,
};

export async function verifyJobTasks(base: string) {
  if (!new URL(process.env.DATABASE_URL || '').pathname.endsWith('_test')) throw new Error('必须使用测试库');
  const { prisma } = await import('../src/database/prisma');
  const owner = randomUUID(), other = randomUUID();
  let calls = 0;
  const model = createServer(async (req, res) => {
    for await (const chunk of req) void chunk;
    const content = JSON.stringify(++calls === 1 ? profile : report);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }] }));
  });
  model.listen(0, '127.0.0.1');
  await once(model, 'listening');

  async function call(path: string, data?: unknown, actor = owner, expected = 200) {
    const response = await fetch(base + '/api/jobs' + path, {
      method: data ? 'POST' : 'GET',
      headers: {
        Cookie: 'token=' + jwt.sign({ userId: actor }, process.env.JWT_SECRET!, { expiresIn: '2m' }),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(data),
    });
    const body = await response.json() as { code: number; data: any };
    assert.equal(body.code, expected, path);
    return body.data;
  }

  async function waitForTask(id: string) {
    for (let i = 0; i < 100; i++) {
      const task = await prisma.jobTask.findUniqueOrThrow({ where: { id } });
      assert.notEqual(task.status, 'failed', task.kind);
      if (task.status === 'completed') {
        assert.equal(task.active_key, null);
        return;
      }
      await sleep(100);
    }
    assert.fail('任务未完成');
  }

  try {
    await prisma.user.createMany({ data: [owner, other].map(id => ({ id, github_id: id, github_login: id })) });
    await prisma.userModelConfig.create({ data: {
      user_id: owner, provider: 'fixture', model_name: 'fixture', display_name: 'fixture', api_key: 'unused',
      base_url: 'http://127.0.0.1:' + (model.address() as AddressInfo).port, is_default: true,
    } });
    const resume = await prisma.resume.create({ data: {
      user_id: owner, title: '测试简历', content: { blocks: [{ type: 'experience', data: [
        { id: 'e1', position: '后端工程师', description: ['使用 Java 建设交易系统'] },
      ] }] },
    } });
    const job = await call('', { title: profile.jobTitle, rawText: '负责企业订单系统设计、开发和性能优化，要求熟悉 Java、Spring Boot 和数据库。' });
    const input = { kind: 'profile', jobId: job.id };
    await call('/tasks', input, other, 404);
    const parsing = await call('/tasks', input);
    assert.equal(parsing.status, 'queued');
    assert.deepEqual(await call('/tasks', undefined, other), []);
    await waitForTask(parsing.id);
    const [draft] = await call('/' + job.id + '/profiles');
    assert.equal(draft.status, 'draft');
    await call('/' + job.id + '/profiles/' + draft.id + '/confirm', {});
    const matching = await call('/tasks', { ...input, kind: 'match', profileId: draft.id, resumeId: resume.id });
    await waitForTask(matching.id);
    assert.equal(calls, 2);
    const summary = async () => (await call('?summary=1'))[0].matches[0];
    assert.deepEqual(await summary(), {
      jobId: job.id, resumeId: resume.id, resumeTitle: resume.title, score: 75, stale: false,
    });
    await prisma.resume.update({ where: { id: resume.id }, data: { title: '测试简历更新' } });
    assert.equal((await summary()).stale, true);
    assert.deepEqual(await call('?summary=1', undefined, other), []);
  } finally {
    model.close();
    await prisma.user.deleteMany({ where: { id: { in: [owner, other] } } });
    await prisma.$disconnect();
  }
}
