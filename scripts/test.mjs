import { readdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join } from 'node:path';

const integration = process.argv.includes('--integration');
const migrateTest = process.argv.includes('--migrate-test');
if ((integration || migrateTest) && !new URL(process.env.DATABASE_URL || 'postgresql://localhost/missing').pathname.endsWith('_test')) {
  throw new Error('Integration tests require DATABASE_URL to name a dedicated _test database');
}
const suffix = integration ? '.integration.ts' : '.test.ts';
function discover(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? discover(path) : path.endsWith(suffix) ? [path] : [];
  }).sort();
}

const files = migrateTest ? [] : discover(integration ? 'tests' : 'src');
if (!migrateTest && !files.length) throw new Error('No tests discovered');
const flags = process.argv.slice(2).filter((flag) => !['--integration', '--migrate-test'].includes(flag));
if (flags.some((flag) => !['--watch', '--experimental-test-coverage'].includes(flag))) {
  throw new Error('Unsupported test runner option');
}
const child = spawn(process.execPath, migrateTest ? ['node_modules/prisma/build/index.js', 'migrate', 'deploy'] : [
  '--import', 'tsx', '--test', ...flags,
  ...(flags.includes('--experimental-test-coverage') ? [
    '--test-coverage-include=src/**/*.ts',
    '--test-coverage-exclude=src/**/*.test.ts',
  ] : []),
  ...files,
], { stdio: 'inherit', env: {
  ...process.env,
  NODE_ENV: 'test',
  ...(flags.includes('--experimental-test-coverage') ? { NODE_V8_COVERAGE: 'coverage' } : {}),
} });
child.once('error', (error) => { console.error(error); process.exitCode = 1; });
child.once('exit', (code) => { process.exitCode = code ?? 1; });
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => child.kill(signal));
