import { setTimeout as wait } from 'node:timers/promises';
import { createSessionGraph } from '../src/ai/graphs/interview-session.graph';
import { prisma } from '../src/database/prisma';

if (process.env.NODE_ENV !== 'test' || !new URL(process.env.DATABASE_URL!).pathname.endsWith('_test')) {
  throw new Error('Dedicated test database required');
}
const [userId, sessionId] = process.argv.slice(2);
if (!userId || !sessionId) throw new Error('Missing test session');
const parent = createSessionGraph({
  async ask() {
    console.log('GENERATED');
    await wait(400);
    return { action: 'next', content: '请举例说明。' };
  },
  async coach() { throw new Error('Unexpected mode'); },
});
try {
  await parent.resume(userId, sessionId);
} catch (err) {
  if (!(err instanceof Error && ['INTERVIEW_NODE_ALREADY_RUNNING', 'INTERVIEW_STATE_CONFLICT'].includes(err.message))) throw err;
} finally {
  await prisma.$disconnect();
}
