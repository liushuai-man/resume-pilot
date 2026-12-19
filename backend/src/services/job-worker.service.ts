import type { JobTask, PrismaClient } from '@prisma/client';
import { prisma } from '../database/prisma';
import { generateMatch, generateProfile } from './job-analysis.service';
import { recognizeScreenshots } from './job-ocr.service';

const db: PrismaClient = prisma;
const failed = { status: 'failed', active_key: null, images: [] };

async function perform(task: JobTask) {
  const { id, user_id: userId } = task;
  if (task.kind === 'ocr') {
    const draft = await recognizeScreenshots(task.images);
    await db.jobTask.update({
      where: { id, status: 'running' },
      data: { status: 'completed', draft, images: [], active_key: null },
    });
    return;
  }

  if (!task.job_id) throw new Error('岗位缺失');
  const job = await db.jobDescription.findFirstOrThrow({
    where: { id: task.job_id, user_id: userId, is_deleted: false },
  });
  if (task.kind === 'profile') return generateProfile(userId, job, id);
  if (!task.profile_id || !task.resume_id) throw new Error('材料缺失');
  const [profile, resume] = await Promise.all([
    db.jobProfile.findFirstOrThrow({
      where: { id: task.profile_id, user_id: userId, job_description_id: job.id, status: 'confirmed' },
    }),
    db.resume.findFirstOrThrow({
      where: { id: task.resume_id, user_id: userId, is_deleted: false },
    }),
  ]);
  return generateMatch(userId, profile, resume, id);
}

// Claim one task at a time per API process. Other instances skip the locked row.
async function processNext() {
  const [task] = await db.$queryRaw<JobTask[]>`
    UPDATE job_tasks SET status = 'running', updated_at = NOW()
    WHERE id = (
      SELECT id FROM job_tasks WHERE status = 'queued'
      ORDER BY created_at, id LIMIT 1 FOR UPDATE SKIP LOCKED
    ) RETURNING *
  `;
  if (!task) return false;
  try {
    await perform(task);
  } catch {
    await db.jobTask.updateMany({ where: { id: task.id, status: 'running' }, data: failed });
  }
  return true;
}

export function startJobWorker() {
  let lastFailure = '';
  let nextCleanup = 0;
  async function poll() {
    let delay = 2000;
    try {
      if (Date.now() >= nextCleanup) {
        await expire();
        nextCleanup = Date.now() + 60_000;
      }
      if (await processNext()) delay = 20;
      if (lastFailure) console.info('岗位任务队列已恢复');
      lastFailure = '';
    } catch (cause) {
      const err = cause as { code?: string; meta?: { code?: string } };
      const code = err?.meta?.code || err?.code || 'unknown';
      if (code !== lastFailure) {
        const hint = ['P2021', 'P2022', '42P01', '42703'].includes(code)
          ? '请检查当前数据库迁移，确认已应用 20261218000000_add_job_tasks'
          : '请检查数据库连接及 job_tasks 表权限';
        console.error(`岗位任务队列不可用（${code}），${hint}。30 秒后自动重试。`);
      }
      lastFailure = code;
      delay = 30_000;
    }
    setTimeout(poll, delay).unref();
  }

  // A crashed worker cannot silently repeat a paid model call. Let the user retry.
  async function expire() {
    await db.jobTask.updateMany({
      where: { status: 'running', updated_at: { lt: new Date(Date.now() - 10 * 60_000) } }, data: failed,
    });
    await db.jobTask.deleteMany({
      where: { status: { not: 'running' }, updated_at: { lt: new Date(Date.now() - 86_400_000) } },
    });
  }

  void poll();
}
