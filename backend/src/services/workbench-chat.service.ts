import { createHash, randomUUID } from 'node:crypto';
import { openReview, reviewSource, type ReviewScope } from './interview-review-link';
import { prisma } from '../database/prisma';
import { chatAgent } from '../ai/agents/chat.agent';
import { vectorMemoryManager } from '../ai/memory/vector-memory';
import type { AIChatRequest } from '../ai/types/chat.types';

export const WORKBENCH_TYPES = ['workbench_general', 'workbench_resume'];
const LEASE_MS = 5 * 60 * 1000;
const fail = (message: string, statusCode = 404): never => { throw Object.assign(new Error(message), { statusCode }); };
type JobScope = { jobId: string; jobProfileId: string };
type MessageBody = { review?: ReviewScope; text: string; status: 'streaming' | 'done' | 'failed'; requestId: string; attempt?: string; jobScope?: JobScope };
const body = (message: any): MessageBody => message.content;
const messageView = (message: any) => ({ id: message.id, role: message.role, content: body(message).text,
  status: body(message).status === 'streaming' && Date.now() - new Date(message.updated_at).getTime() > LEASE_MS ? 'failed' : body(message).status,
  requestId: body(message).requestId, review: body(message).review, ...(body(message).jobScope ? { jobScope: body(message).jobScope } : {}) });

// Pair by request identity: database timestamps can tie within one transaction.
function ordered(records: any[]): any[] {
  const replies = new Map(records.filter((m) => m.role === 'assistant').map((m) => [body(m).requestId, m]));
  return records.filter((m) => m.role === 'user').flatMap((m) => {
    const reply = replies.get(body(m).requestId);
    return reply ? [m, reply] : [m];
  });
}

// Dependencies are injectable so isolation and replay can be tested without a model.
export function createWorkbenchChatService(db = prisma, invoke = (request: AIChatRequest, delta: (text: string) => void) => chatAgent.chatStream(request, delta)) {
  async function owned(userId: string, id: string, client = db) {
    const session = await client.chatSession.findFirst({ where: { id, user_id: userId, is_deleted: false, session_type: { in: WORKBENCH_TYPES } } });
    if (!session) return fail('会话不存在或无权访问');
    let resume = null;
    if (session.resume_id) {
      resume = await client.resume.findFirst({ where: { id: session.resume_id, user_id: userId, is_deleted: false } });
      if (!resume) return fail('简历不存在或无权访问');
    }
    return { session, resume };
  }
  return {
    async openReview(userId: string, scope: ReviewScope) {
      // Concurrent first opens can require a cold second PostgreSQL connection.
      return db.$transaction((tx: any) => openReview(tx, userId, scope), { maxWait: 5000 });
    },
    async create(userId: string, resumeId?: string) {
      if (resumeId && !await db.resume.findFirst({ where: { id: resumeId, user_id: userId, is_deleted: false } })) return fail('简历不存在或无权访问');
      return db.chatSession.create({ data: { id: randomUUID(), user_id: userId, resume_id: resumeId || null,
        session_type: resumeId ? 'workbench_resume' : 'workbench_general', title: '新对话' } });
    },
    async list(userId: string, resumeId?: string) {
      if (resumeId && !await db.resume.findFirst({ where: { id: resumeId, user_id: userId, is_deleted: false } })) return fail('简历不存在或无权访问');
      return db.chatSession.findMany({ where: { NOT: { id: { startsWith: 'review-' } }, user_id: userId, resume_id: resumeId || null, is_deleted: false,
        session_type: resumeId ? 'workbench_resume' : 'workbench_general' }, orderBy: [{ updated_at: 'desc' }, { id: 'desc' }], take: 100,
        select: { id: true, title: true, resume_id: true, updated_at: true } });
    },
    async detail(userId: string, id: string, review?: ReviewScope) {
      if (id.startsWith('review-') !== !!review) return fail('请从面试报告进入复盘');
      const { session } = await owned(userId, id);
      if (review) await reviewSource(db, userId, review, id);
      const messages = await db.chatMessage.findMany({ where: { session_id: id, is_deleted: false }, orderBy: [{ created_at: 'asc' }, { id: 'asc' }] });
      return { id: session.id, resumeId: session.resume_id, messages: ordered(messages).filter(m => !review || body(m).review?.questionId === review.questionId).map(messageView) };
    },
    async getReviewDraft(userId: string, id: string) {
      await owned(userId, id);
      const draft = await db.chatMessage.findFirst({ where: { session_id: id, role: 'review_draft', is_deleted: false } });
      return draft?.content ?? null;
    },
    async saveReviewDraft(userId: string, id: string, draft: { jobId: string; analysisId: string; requirementIndex: number; text: string } | null) {
      await db.$transaction(async (tx: any) => {
        await tx.$queryRawUnsafe('SELECT id FROM chat_sessions WHERE id = $1 FOR UPDATE', id);
        const { resume } = await owned(userId, id, tx);
        const draftId = createHash('sha256').update(`${id}:review-draft`).digest('hex');
        if (!draft) {
          await tx.chatMessage.updateMany({ where: { id: draftId, session_id: id }, data: { is_deleted: true } });
          return;
        }
        if (!resume) return fail('请选择简历后再保存审阅草稿', 409);
        const analysis = await tx.jobMatchAnalysis.findFirst({
          where: { id: draft.analysisId, user_id: userId, resume_id: resume.id, job_profile: { job_description_id: draft.jobId, user_id: userId, job_description: { is_deleted: false } } },
          select: { requirements: true, job_profile_id: true },
        });
        if (!analysis || !Array.isArray(analysis.requirements) || !analysis.requirements[draft.requirementIndex]) return fail('找不到本次修改对应的岗位匹配报告');
        const content = { ...draft, jobProfileId: analysis.job_profile_id };
        await tx.chatMessage.upsert({
          where: { id: draftId },
          create: { id: draftId, session_id: id, role: 'review_draft', content },
          update: { content, is_deleted: false },
        });
      });
    },
    async remove(userId: string, id: string) {
      await db.$transaction(async (tx: any) => {
        await tx.$queryRawUnsafe('SELECT id FROM chat_sessions WHERE id = $1 FOR UPDATE', id);
        await owned(userId, id, tx);
        await tx.chatSession.update({ where: { id }, data: { is_deleted: true } });
        await tx.chatMessage.updateMany({ where: { session_id: id }, data: { is_deleted: true } });
        if (id.startsWith('review-')) await tx.interviewReviewLink.deleteMany({ where: { chat_session_id: id, user_id: userId } });
        await tx.aiMemory.deleteMany({ where: { user_id: userId, session_id: id } });
      });
    },
    async send(userId: string, id: string, requestId: string, text: string, delta: (text: string) => void, jobScope?: JobScope, review?: ReviewScope) {
      if (id.startsWith('review-') !== !!review || (review && jobScope)) return fail('复盘引用不匹配', 409);
      const attempt = randomUUID();
      const assistantId = createHash('sha256').update(`${id}:${requestId}:assistant`).digest('hex');
      const userMessageId = createHash('sha256').update(`${id}:${requestId}:user`).digest('hex');
      const prepared = await db.$transaction(async (tx: any) => {
        await tx.$queryRawUnsafe('SELECT id FROM chat_sessions WHERE id = $1 FOR UPDATE', id);
        const { session, resume } = await owned(userId, id, tx);
        const source = review ? await reviewSource(tx, userId, review, id) : undefined;
        const records = await tx.chatMessage.findMany({ where: { session_id: id, is_deleted: false }, orderBy: [{ created_at: 'asc' }, { id: 'asc' }] });
        const previous = records.find((m: any) => m.id === assistantId);
        const previousUser = records.find((m: any) => m.id === userMessageId);
        if (previousUser) {
          const prior = body(previousUser);
          if (prior.review?.questionId !== review?.questionId || prior.review?.mode !== review?.mode
            || prior.review?.resultId !== review?.resultId || prior.text !== text || prior.jobScope?.jobId !== jobScope?.jobId || prior.jobScope?.jobProfileId !== jobScope?.jobProfileId) {
            return fail('同一请求标识不能修改消息内容或岗位材料及复盘引用', 409);
          }
        }
        if (previous && body(previous).status === 'done') return { replay: body(previous).text };
        const profile = jobScope ? await tx.jobProfile.findFirst({
          where: { id: jobScope.jobProfileId, user_id: userId, status: 'confirmed', job_description_id: jobScope.jobId, job_description: { user_id: userId, is_deleted: false } },
          include: { job_description: { select: { raw_text: true } } },
        }) : null;
        if (jobScope && !profile) return fail('岗位画像不可用或已更新，请重新选择', 409);
        if (records.some((m: any) => m.role === 'assistant' && body(m).status === 'streaming' && Date.now() - new Date(m.updated_at).getTime() < LEASE_MS)) return fail('当前会话仍在生成，请稍后刷新', 409);
        for (const m of records.filter((m: any) => m.role === 'assistant' && body(m).status === 'streaming')) {
          await tx.chatMessage.update({ where: { id: m.id }, data: { content: { ...body(m), status: 'failed' } } });
        }
        if (!previousUser) await tx.chatMessage.create({ data: { id: userMessageId, session_id: id, role: 'user', content: { text, status: 'done', requestId, ...(review ? { review } : {}), ...(jobScope ? { jobScope } : {}) } } });
        await tx.chatMessage.upsert({ where: { id: assistantId }, create: { id: assistantId, session_id: id, role: 'assistant', content: { text: '', status: 'streaming', requestId, attempt, ...(review ? { review } : {}) } }, update: { content: { text: '', status: 'streaming', requestId, attempt, ...(review ? { review } : {}) } } });
        await tx.chatSession.update({ where: { id }, data: { title: session.title === '新对话' ? text.slice(0, 40) : session.title, updated_at: new Date() } });
        const completed = new Set(records.filter((m: any) => m.role === 'assistant' && body(m).status === 'done'
          && (!review || (review.mode === 'discuss' && body(m).review?.questionId === review.questionId))).map((m: any) => body(m).requestId));
        const messages = ordered(records).filter((m: any) => completed.has(body(m).requestId)).slice(-20).map((m: any) => ({ role: m.role, content: body(m).text }));
        messages.push({ role: 'user', content: text });
        return { request: { sessionId: id, userId, resumeId: session.resume_id || undefined, resumeContent: resume?.content, messages, skipMemoryWrite: true, interviewReview: source?.context,
          jobContext: profile ? { title: profile.job_title, version: profile.version, text: profile.job_description.raw_text.slice(0, 8000) } : undefined } as AIChatRequest };
      });
      if ('replay' in prepared) return prepared.replay as string;
      let content = '';
      try {
        const result = await invoke(prepared.request!, (chunk) => { content += chunk; if (!review) delta(chunk); });
        await db.$transaction(async (tx: any) => {
          await tx.$queryRawUnsafe('SELECT id FROM chat_sessions WHERE id = $1 FOR UPDATE', id);
          await owned(userId, id, tx);
          if (review) await reviewSource(tx, userId, review, id);
          const current = await tx.chatMessage.findUnique({ where: { id: assistantId } });
          if (!current || body(current).status !== 'streaming' || body(current).attempt !== attempt || Date.now() - new Date(current.updated_at).getTime() >= LEASE_MS) return fail('生成已过期，请重新发送', 409);
          await tx.chatMessage.update({ where: { id: assistantId }, data: { content: { text: result, status: 'done', requestId, ...(review ? { review } : {}) } } });
        });
        // A report may be deleted during generation. Release review text only after revalidation.
        if (review) delta(result);
        if (!review && db === prisma) void vectorMemoryManager.addConversationTurn(id, text, result, userId, prepared.request?.resumeId).catch(() => console.warn('Unable to save scoped chat memory'));
        return result;
      } catch (cause) {
        await db.chatMessage.updateMany({ where: { id: assistantId, is_deleted: false, content: { path: ['attempt'], equals: attempt } }, data: { content: { text: content, status: 'failed', requestId, ...(review ? { review } : {}) } } });
        throw cause;
      }
    },
  };
}

export const workbenchChatService = createWorkbenchChatService();
