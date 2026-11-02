import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prisma } from '../../database/prisma';
import { VectorMemoryManager } from './vector-memory';

test('vector lookup and keyword fallback carry identical owner/session/resume scope', async () => {
  const original = prisma.$queryRawUnsafe;
  const calls: { sql: string; params: unknown[] }[] = [];
  prisma.$queryRawUnsafe = async (sql: string, ...params: unknown[]) => { calls.push({ sql, params }); return []; };
  try {
    const manager = new VectorMemoryManager();
    (manager as any).getEmbeddingRuntime = async () => ({ modelKey: 'fake', embeddings: { embedQuery: async () => [1, 0] } });
    for (const resumeId of ['resume-a', undefined]) {
      calls.length = 0;
      await manager.retrieveMemory({ userId: 'owner', sessionId: 'session-a', resumeId, query: 'hello' });
      assert.equal(calls.length, 2);
      assert.deepEqual(calls[0].params.slice(-2), ['session-a', resumeId || null]);
      assert.deepEqual(calls[1].params, ['owner', 'session-a', resumeId || null]);
      for (const call of calls) {
        assert.match(call.sql, /NOT s.is_deleted/);
        assert.match(call.sql, /workbench_general/);
        assert.match(call.sql, /workbench_resume/);
        assert.match(call.sql, /NOT r.is_deleted/);
        assert.match(call.sql, /IS NOT DISTINCT FROM/);
      }
    }
  } finally { prisma.$queryRawUnsafe = original; }
});
