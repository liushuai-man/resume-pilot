import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import test from 'node:test';
import { verifyJobTasks } from './job-tasks';

test('compiled server starts with PostgreSQL and Redis and can be stopped', { timeout: 75_000 }, async t => {
  const child = spawn(process.execPath, ['dist/server.js'], {
    env: { ...process.env, PORT: '4311' }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  const exited = once(child, 'exit');
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });
  try {
    let healthy = false;
    for (let attempt = 0; attempt < 200; attempt++) {
      if (child.exitCode !== null) throw new Error(`Server exited before readiness: ${output}`);
      try {
        const response = await fetch('http://127.0.0.1:4311/health', { signal: AbortSignal.timeout(1000) });
        if (response.ok) { healthy = true; break; }
      } catch { /* Wait for infrastructure connections and HTTP listener. */ }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    assert.ok(healthy, `Server did not become ready: ${output}`);
    await t.test('岗位后台任务隔离、画像确认、匹配和报告过期', () => verifyJobTasks('http://127.0.0.1:4311'));
  } finally {
    child.kill('SIGTERM');
    await exited;
  }
});
