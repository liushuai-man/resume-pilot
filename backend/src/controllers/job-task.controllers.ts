import type { Response } from 'express';
import multer from 'multer';
import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../database/prisma';
import type { AuthRequest } from '../middlewares/auth.middleware';
import { badRequest, error, notFound, success } from '../utils/response';


const input = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('ocr') }),
  z.object({ kind: z.literal('profile'), jobId: z.string().uuid() }),
  z.object({ kind: z.literal('match'), jobId: z.string().uuid(), resumeId: z.string().uuid(), profileId: z.string().uuid() }),
]);

const fields = {
  id: true, kind: true, status: true, job_id: true, resume_id: true, profile_id: true, draft: true,
} as const;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { files: 5, fileSize: 4 * 1024 * 1024, fields: 1, fieldSize: 32 },
}).array('images', 5);

export function uploadScreenshots(req: AuthRequest, res: Response, next: () => void) {
  upload(req, res, cause => {
    if (cause) return badRequest(res, '最多上传 5 张截图，每张不超过 4 MB');
    next();
  });
}

export function jobTaskHandlers(db: PrismaClient) {
  async function enqueueJobTask(req: AuthRequest, res: Response) {
    const userId = req.user?.id;
    if (!userId) return error(res, '未登录', 401);
    const parsed = input.safeParse(req.body);
    if (!parsed.success) return badRequest(res, '任务参数无效');
    const data = parsed.data;
    const files = Array.isArray(req.files) ? req.files : [];
    const jobId = data.kind === 'ocr' ? null : data.jobId;
    const resumeId = data.kind === 'match' ? data.resumeId : null;
    const profileId = data.kind === 'match' ? data.profileId : null;
    try {
      if (data.kind === 'ocr') {
        if (!files.length || files.some(file => !/^image\/(png|jpeg|webp)$/.test(file.mimetype)) ||
            files.reduce((sum, file) => sum + file.size, 0) > 9 * 1024 * 1024) {
          return badRequest(res, '请上传总计不超过 9 MB 的 PNG、JPEG 或 WebP 截图');
        }
      } else {
        if (files.length) return badRequest(res, '无需上传截图');
        const job = await db.jobDescription.findFirst({
          where: { id: data.jobId, user_id: userId, is_deleted: false }, select: { id: true },
        });
        if (!job) return notFound(res, '岗位不存在');
        if (data.kind === 'match') {
          const [profile, resume] = await Promise.all([
            db.jobProfile.findFirst({ where: { id: data.profileId, job_description_id: job.id, user_id: userId, status: 'confirmed' }, select: { id: true } }),
            db.resume.findFirst({ where: { id: data.resumeId, user_id: userId, is_deleted: false }, select: { id: true } }),
          ]);
          if (!profile || !resume) return badRequest(res, '画像或简历已变更，请重新选择');
        }
      }

      const task = await db.jobTask.create({
        data: {
          user_id: userId, kind: data.kind, job_id: jobId, resume_id: resumeId, profile_id: profileId,
          active_key: [userId, data.kind, jobId, resumeId].join(':'),
          images: files.map(file => file.buffer),
        },
        select: fields,
      });
      return success(res, task);
    } catch (cause) {
      if ((cause as { code?: string }).code === 'P2002') return badRequest(res, '同一任务正在处理，请稍后查看');
      return error(res, '暂时无法创建任务', 500);
    }
  }

  async function listJobTasks(req: AuthRequest, res: Response) {
    const userId = req.user?.id;
    if (!userId) return error(res, '未登录', 401);
    try {
      return success(res, await db.jobTask.findMany({
        where: { user_id: userId, OR: [{ status: { not: 'completed' } }, { kind: 'ocr' }] },
        select: fields, orderBy: { created_at: 'desc' },
      }));
    } catch { return error(res, '任务列表加载失败', 500); }
  }

  async function dismissJobTask(req: AuthRequest, res: Response) {
    const userId = req.user?.id;
    if (!userId) return error(res, '未登录', 401);
    try {
      await db.jobTask.deleteMany({
        where: { id: req.params.taskId, user_id: userId, status: { in: ['failed', 'completed'] } },
      });
      return success(res, null);
    } catch { return error(res, '任务移除失败', 500); }
  }

  return { enqueueJobTask, listJobTasks, dismissJobTask };
}

export const { enqueueJobTask, listJobTasks, dismissJobTask } = jobTaskHandlers(prisma);
