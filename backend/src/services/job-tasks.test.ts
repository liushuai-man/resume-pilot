import test from 'node:test';
import assert from 'node:assert/strict';
import type { PrismaClient } from '@prisma/client';
import type { Response } from 'express';
import type { AuthRequest } from '../middlewares/auth.middleware';
import { mergeScreenshots } from './job-ocr.service';

test('screenshots preserve order and only remove overlapping lines', () => {
  assert.equal(mergeScreenshots(['前 端 工程 师\nReact Developer']), '前端工程师\nReact Developer');
  assert.equal(mergeScreenshots(['岗位\n技能\nReact ', '技能\r\nReact\n项目\n技能']), '岗位\n技能\nReact\n项目\n技能');
});

test('tasks only expose and dismiss results for their owner, and reject foreign jobs', async () => {
  process.env.NODE_ENV = 'test';
  const { jobTaskHandlers } = await import('../controllers/job-task.controllers');
  const req = { user: { id: 'owner' }, params: { taskId: 'id' },
    body: { kind: 'profile', jobId: '11111111-1111-4111-8111-111111111111' } } as unknown as AuthRequest;
  const res = { json: (value: unknown) => value, status: () => res } as unknown as Response;
  let checks = 0;
  const { listJobTasks, dismissJobTask, enqueueJobTask } = jobTaskHandlers({
    jobTask: {
      findMany({ where, select }: { where: { user_id: string }; select: Record<string, boolean> }) {
        assert.equal(where.user_id, 'owner');
        assert.equal(select.images, undefined);
        checks++;
        return [];
      },
      deleteMany({ where }: { where: unknown }) {
        assert.deepEqual(where, { id: 'id', user_id: 'owner', status: { in: ['failed', 'completed'] } });
        checks++;
      },
    },
    jobDescription: {
      findFirst({ where }: { where: { user_id: string } }) {
        assert.equal(where.user_id, 'owner');
        checks++;
        return null;
      },
    },
  } as unknown as PrismaClient);
  assert.equal((await listJobTasks(req, res)).code, 200);
  assert.equal((await dismissJobTask(req, res)).code, 200);
  assert.equal((await enqueueJobTask(req, res)).code, 404);
  assert.equal(checks, 3);
});
