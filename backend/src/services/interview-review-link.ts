import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';

export const reviewScope = z.object({
  resultId: z.string().min(1).max(128), questionId: z.string().min(1).max(128),
  mode: z.enum(['discuss', 'retry']),
}).strict();
export type ReviewScope = z.infer<typeof reviewScope>;
const reportSchema = z.object({
  reportVersion: z.literal('interview-report-v4-main-group'),
  questions: z.array(z.object({ id: z.string(), content: z.string(), followUpFrom: z.string().optional() })),
  answers: z.array(z.object({ questionId: z.string(), content: z.string() })),
  skipped: z.array(z.string()).default([]),
  questionEvaluations: z.array(z.object({ questionId: z.string(), feedback: z.string(), score: z.number(),
    strengths: z.array(z.string()).optional(), weaknesses: z.array(z.string()).optional() })),
});

function unavailable(): never {
  throw Object.assign(new Error('复盘来源已删除或无权访问，请返回面试记录'), { statusCode: 404 });
}

export async function reviewSource(tx: Prisma.TransactionClient, userId: string, scope: ReviewScope, chatId?: string) {
  const result = await tx.interviewResult.findFirst({
    where: { id: scope.resultId, user_id: userId, is_deleted: false, status: 'completed',
      session: { user_id: userId, is_deleted: false, session_type: 'interview' } },
    select: { report: true, review_link: true },
  });
  const parsed = reportSchema.safeParse(result?.report);
  if (!result || !parsed.success) return unavailable();
  const link = result.review_link;
  if ((link && link.user_id !== userId) || (chatId && link?.chat_session_id !== chatId)) return unavailable();
  const { questions, answers, skipped, questionEvaluations } = parsed.data;
  const options = questions.filter(q => !skipped.includes(q.id) && answers.some(a => a.questionId === q.id && a.content.trim())
    && questionEvaluations.some(e => e.questionId === q.id));
  const question = options.find(q => q.id === scope.questionId);
  if (!question) return unavailable();
  const parent = questions.find(q => q.id === question.followUpFrom)?.content;
  const answer = answers.find(a => a.questionId === question.id)!.content;
  const evaluation = questionEvaluations.find(e => e.questionId === question.id)!;
  return { link, options, context: { parent, question: question.content, answer, evaluation, mode: scope.mode } };
}

export async function openReview(tx: Prisma.TransactionClient, userId: string, scope: ReviewScope) {
  await tx.$queryRawUnsafe('SELECT id FROM interview_results WHERE id = $1 AND user_id = $2 FOR UPDATE', scope.resultId, userId);
  const { link, options, context } = await reviewSource(tx, userId, scope);
  if (link) {
    const chat = await tx.chatSession.findFirst({ where: { id: link.chat_session_id, user_id: userId,
      session_type: 'workbench_general', is_deleted: false } });
    if (!chat) return unavailable();
    return { id: chat.id, options, context };
  }
  const id = 'review-' + randomUUID();
  await tx.chatSession.create({ data: { id, user_id: userId, session_type: 'workbench_general', title: '面试复盘' } });
  await tx.interviewReviewLink.create({ data: { result_id: scope.resultId, user_id: userId, chat_session_id: id } });
  return { id, options, context };
}
