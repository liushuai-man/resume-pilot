import assert from 'node:assert/strict';
import test from 'node:test';
import { queueHealth } from './job-queue-health';

test('队列故障期间按错误码去重，保留阶段与迁移提示，恢复后重新报告', () => {
  const errors: string[] = [];
  const info: string[] = [];
  const health = queueHealth({ error: msg => errors.push(msg), info: msg => info.push(msg) });
  for (let i = 0; i < 20; i++) {
    health.failure({ code: 'P2021' }, '清理');
    health.failure({ code: 'P2010', meta: { code: '42P01' } }, '领取');
  }
  assert.equal(errors.length, 2);
  assert.match(errors[0], /清理.*P2021.*20261218000000_add_job_tasks/);
  assert.match(errors[1], /领取.*42P01.*缺表/);
  health.recovered();
  health.recovered();
  assert.deepEqual(info, ['岗位任务队列已恢复']);
  health.failure({ code: 'P2021' }, '清理');
  assert.equal(errors.length, 3);
});
