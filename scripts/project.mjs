import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { copyFileSync, existsSync } from 'node:fs';

const root = fileURLToPath(new URL('../', import.meta.url));
const applications = ['backend', 'frontend'];
const children = new Set();
let stopping = false;

function run(directory, args) {
  const manager = process.env.npm_execpath;
  const command = manager ? process.execPath : (process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm');
  const commandArgs = manager ? [manager, ...args] : args;
  const child = spawn(command, commandArgs, {
    cwd: directory ? `${root}/${directory}` : root,
    stdio: 'inherit',
    detached: process.platform !== 'win32',
    shell: !manager && process.platform === 'win32',
    env: process.env,
  });
  children.add(child);
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      children.delete(child);
      if (code === 0 || stopping) resolve();
      else reject(new Error(`${directory || 'root'}: ${args.join(' ')} exited (${code ?? signal})`));
    });
  });
}

async function stop() {
  stopping = true;
  await Promise.all([...children].map((child) => new Promise((resolve) => {
    if (!child.pid) return resolve();
    if (process.platform === 'win32') {
      const killer = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
      killer.once('error', resolve);
      killer.once('exit', resolve);
    } else {
      try { process.kill(-child.pid, 'SIGTERM'); } catch { return resolve(); }
      const timeout = setTimeout(() => {
        try { process.kill(-child.pid, 'SIGKILL'); } catch { /* Already stopped. */ }
        resolve();
      }, 5000);
      child.once('exit', () => { clearTimeout(timeout); resolve(); });
    }
  })));
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => { void stop().then(() => { process.exitCode = signal === 'SIGINT' ? 130 : 143; }); });
}

try {
  const task = process.argv[2];
  if (task === 'setup') {
    if (!existsSync(`${root}/.env`)) {
      if (existsSync(`${root}/backend/.env`) || existsSync(`${root}/frontend/.env`) || existsSync(`${root}/frontend/.env.local`)) {
        throw new Error('Legacy environment files found. Merge them into the root .env before running setup.');
      }
      copyFileSync(`${root}/config/env/.env.example`, `${root}/.env`);
      console.log('Created root .env for local development; configure GitHub OAuth before login.');
    }
    for (const app of applications) await run(app, ['install', '--frozen-lockfile']);
    await run('backend', ['run', 'prisma:generate']);
  } else if (task === 'dev') {
    // A failed server must stop its sibling instead of leaving a half-working session.
    await Promise.race(applications.map((app) => run(app, ['run', 'dev'])));
    await stop();
  } else if (task === 'check') {
    for (const check of ['lint', 'typecheck', 'test', 'build']) {
      for (const app of applications) await run(app, ['run', check]);
    }
  } else if (['test:e2e', 'test:hmr'].includes(task)) {
    await run('frontend', ['run', task]);
  } else if (['lint', 'typecheck', 'test', 'test:coverage', 'build'].includes(task)) {
    for (const app of applications) await run(app, ['run', task]);
  } else {
    throw new Error(`Unknown task: ${task}`);
  }
} catch (error) {
  console.error(error.message);
  await stop();
  process.exitCode = 1;
}
