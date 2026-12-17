import type { Request, Response } from 'express';
import { z } from 'zod';
import { workbenchChatService as service } from '../services/workbench-chat.service';
import { reviewScope } from '../services/interview-review-link';
import { success } from '../utils/response';

function failure(res: Response, cause: unknown) {
  const code = cause instanceof z.ZodError ? 400 : (cause as { statusCode?: number }).statusCode || 500;
  return res.status(code).json({ code, message: code === 500 ? '会话操作失败，请稍后重试' : (cause as Error).message, data: null });
}
const owner = (req: Request) => (req as any).user.id as string;
const scope = z.object({ resumeId: z.string().uuid().optional() });

export const openInterviewReview = async (req: Request, res: Response) => {
  try { return success(res, await service.openReview(owner(req), reviewScope.parse(req.body))); }
  catch (cause) { return failure(res, cause); }
};
export const createConversation = async (req: Request, res: Response) => {
  try { const input = scope.parse(req.body); return success(res, await service.create(owner(req), input.resumeId)); } catch (cause) { return failure(res, cause); }
};
export const listConversations = async (req: Request, res: Response) => {
  try { const input = scope.parse(req.query); return success(res, await service.list(owner(req), input.resumeId)); } catch (cause) { return failure(res, cause); }
};
export const getConversation = async (req: Request, res: Response) => {
  try { return success(res, await service.detail(owner(req), req.params.id, req.query.resultId ? reviewScope.parse(req.query) : undefined)); } catch (cause) { return failure(res, cause); }
};
export const deleteConversation = async (req: Request, res: Response) => {
  try { await service.remove(owner(req), req.params.id); return success(res, null); } catch (cause) { return failure(res, cause); }
};
export const getReviewDraft = async (req: Request, res: Response) => {
  try { return success(res, await service.getReviewDraft(owner(req), req.params.id)); } catch (cause) { return failure(res, cause); }
};
export const saveReviewDraft = async (req: Request, res: Response) => {
  try {
    const input = z.object({ draft: z.object({
      jobId: z.string().uuid(), analysisId: z.string().uuid(), requirementIndex: z.number().int().nonnegative(), text: z.string().max(20000),
    }).nullable() }).strict().parse(req.body);
    await service.saveReviewDraft(owner(req), req.params.id, input.draft);
    return success(res, null);
  } catch (cause) { return failure(res, cause); }
};
export const streamConversation = async (req: Request, res: Response) => {
  const emit = (type: string, data: object) => { if (!res.destroyed) res.write(`data: ${JSON.stringify({ type, ...data })}\n\n`); };
  try {
    const input = z.object({
      review: reviewScope.optional(),
      requestId: z.string().uuid(), text: z.string().trim().min(1).max(20000),
      jobId: z.string().uuid().optional(), jobProfileId: z.string().uuid().optional(),
    }).strict().refine((value) => Boolean(value.jobId) === Boolean(value.jobProfileId), '岗位和画像必须同时选择').parse(req.body);
    // Validate ownership before opening a successful event stream.
    await service.detail(owner(req), req.params.id, input.review);
    res.status(200).set({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' });
    res.flushHeaders();
    emit('started', {});
    const content = await service.send(owner(req), req.params.id, input.requestId, input.text, (delta) => emit('delta', { delta }), input.jobId && input.jobProfileId ? { jobId: input.jobId, jobProfileId: input.jobProfileId } : undefined, input.review);
    emit('completed', { content });
    res.end();
  } catch (cause) {
    if (!res.headersSent) return failure(res, cause);
    emit('failed', { message: (cause as { statusCode?: number }).statusCode ? (cause as Error).message : '对话未完成，请刷新后重试' });
    res.end();
  }
};
