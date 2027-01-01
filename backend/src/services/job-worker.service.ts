import { queueHealth } from './job-queue-health';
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

export function startJobWorker(enabled = () => true) {
  let stopping = false;
  let current: Promise<void>;
  function schedule() {
    if (!stopping) current = poll();
  }

  const health = queueHealth();
  let nextCleanup = 0;
  async function poll() {
    let delay = 2000;
    let stage: '清理' | '领取' = '清理';
    try {
      if (!enabled()) {
        setTimeout(schedule, delay).unref();
        return;
      }
      if (Date.now() >= nextCleanup) {
        await expire();
        nextCleanup = Date.now() + 60_000;
      }
      stage = '领取';
      if (!stopping && enabled() && await processNext()) delay = 20;
      health.recovered();
    } catch (cause) {
      health.failure(cause, stage);
      delay = 30_000;
    }
    if (!stopping) setTimeout(schedule, delay).unref();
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

  schedule();
  return async () => {
    stopping = true;
    await current;
  };
}
