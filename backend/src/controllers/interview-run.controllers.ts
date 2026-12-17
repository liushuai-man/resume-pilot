import type { Response, RequestHandler } from 'express';
import { z } from 'zod';
import { createRunId, InterviewStreamPublisher } from '../ai/streaming/interview-stream.publisher';
import type { AuthRequest } from '../middlewares/auth.middleware';
import { listRuns, runDetail, runSession, startSimulation, startPractice, practiceSummaries } from '../services/interview-run.service';
import { error, success } from '../utils/response';
import { changePersona, createPersona, listPersonas, promptText } from '../services/interview-persona.service';

const id = z.string().trim().min(1).max(128);
const revision = z.number().int().nonnegative();
const start = z.object({
  operation: z.literal('start'), startKey: id, resumeId: id, mode: z.literal('simulation').optional(),
  personaRef: z.object({ id, revision }).strict().optional(), override: promptText.optional(),
  personalized: z.boolean().optional(),
  practiceTopic: z.string().trim().max(200).optional(),
  jobProfileId: id.optional(), targetPosition: z.string().trim().max(200).optional(),
  questionCount: z.number().int().min(3).max(10).optional(),
}).strict();
const next = z.object({ operation: z.literal('next_question'), sessionId: id, submissionId: id }).strict();
const finish = z.object({ operation: z.literal('finish'), sessionId: id, revision }).strict();
const practiceStart = z.object({ operation: z.literal('start'), startKey: id,
  personaRef: z.object({ id, revision }).strict().optional(),
  plan: z.enum(['project', 'decisions', 'outcomes']).optional(),
  mode: z.literal('coaching'), goal: z.string().trim().min(1).max(200) }).strict();
const practiceAction = z.object({ action: z.enum(['hint', 'retry', 'advance', 'replace']),
  revision, questionId: id, actionId: id }).strict();
const operation = z.union([start, practiceStart, next, finish]);
const answer = z.object({
  sessionId: id, submissionId: id, questionId: id, revision, action: z.enum(['answer', 'skip']),
  answer: z.string().trim().max(20000).default(''),
}).strict().refine(input => Boolean(input.answer) === (input.action === 'answer'));

function failure(err: unknown) {
  const code = err instanceof Error ? err.message : '';
  if (err instanceof z.ZodError) return { status: 400, message: '面试请求参数无效' };
  if (code === 'MODEL_CONFIG_REQUIRED') return { status: 400, message: '请先设置默认聊天模型' };
  if (code === 'JOB_PROFILE_NOT_CONFIRMED') return { status: 400, message: '岗位画像不可用' };
  if (code === 'INTERVIEW_NODE_ALREADY_RUNNING') return { status: 409, message: '任务正在执行，请稍后刷新' };
  if (code === 'INTERVIEW_STATE_CONFLICT') return { status: 409, message: '场次进度已变化，请刷新后核对' };
  if (['RESUME_NOT_FOUND', 'INTERVIEW_RESULT_NOT_FOUND', 'Interview session not found or forbidden',
    'Interview session is no longer active'].includes(code)) return { status: 404, message: '场次或面试材料不可用' };
  return { status: 500, message: '无法完成该操作，请刷新后重试' };
}

async function execute(userId: string, input: z.infer<typeof operation>) {
  if (input.operation === 'start') {
    const created = input.mode === 'coaching' ? await startPractice(userId, input.startKey, input.goal, input)
      : await startSimulation(userId, input);
    return { ...created, ...await runDetail(userId, created.sessionId) };
  }
  const session = runSession(userId, input.sessionId);
  return input.operation === 'next_question'
    ? session.next(input.submissionId)
    : session.control('finish', input.revision);
}

type Action = 'start' | 'next_question' | 'finish' | 'answer' | 'pause' | 'resume' | 'list' | 'detail' | 'streams'
  | 'capabilities' | 'personas' | 'createPersona' | 'updatePersona' | 'deletePersona';

export function runHandler(action: Action | 'practice' | 'summaries' | 'summary'): RequestHandler {
  return async (req: AuthRequest, res: Response) => {
    const userId = req.user?.id;
    if (!userId) return error(res.status(401), '需要登录', 401);
    let stream: InterviewStreamPublisher | undefined;
    try {
      const enabled = process.env.INTERVIEW_MAIN_V2_ENABLED === 'true';
      const coaching = process.env.INTERVIEW_COACHING_ENABLED === 'true';
      if (action === 'capabilities') return success(res, { enabled, coaching, detailed: process.env.INTERVIEW_DETAILED_NEXT_QUESTION === 'true' });
      if (action === 'practice') return success(res, await runSession(userId, id.parse(req.params.id)).practice(practiceAction.parse(req.body)));
      if (action === 'summaries' || action === 'summary') return success(res,
        await practiceSummaries(userId, action === 'summary' ? id.parse(req.params.id) : undefined));
      if (action === 'personas') return success(res, await listPersonas(userId));
      if (action === 'createPersona') {
        if (!enabled) return error(res.status(404), '新版面试暂未开放', 404);
        return success(res, await createPersona(userId, req.body));
      }
      if (action === 'updatePersona' || action === 'deletePersona') {
        const expected = revision.parse(req.body?.revision);
        const { revision: _, ...fields } = req.body;
        return success(res, await changePersona(userId, id.parse(req.params.id), expected,
          action === 'deletePersona' ? null : fields));
      }
      if (action === 'list') return success(res, await listRuns(userId));
      if (action === 'detail') return success(res, await runDetail(userId, id.parse(req.params.id)));
      if (action === 'pause' || action === 'resume') {
        const session = runSession(userId, id.parse(req.params.id));
        return success(res, await session.control(action === 'pause' ? 'pause' : 'unpause', revision.parse(req.body?.revision)));
      }
      if (action === 'answer') {
        const { sessionId, answer: content, ...fields } = answer.parse(req.body);
        return success(res, await runSession(userId, sessionId).submit({ ...fields, content }));
      }
      const input = operation.parse(action === 'streams' ? req.body : { ...req.body, operation: action });
      // Disable new starts independently of recovery for existing runs.
      if (input.operation === 'start' && !(input.mode === 'coaching' ? coaching : enabled)) {
        return error(res.status(404), '新版面试暂未开放', 404);
      }
      if (action !== 'streams') return success(res, await execute(userId, input));
      stream = new InterviewStreamPublisher(res, createRunId(), input.operation,
        input.operation === 'start' ? undefined : input.sessionId);
      stream.open();
      await stream.started({ protocolVersion: 1 });
      await stream.stage(input.operation === 'finish' ? 'evaluating_answers' : 'generating');
      const result = await execute(userId, input);
      stream.setSessionId(result.sessionId);
      await stream.committed({ session: result });
      await stream.completed();
    } catch (err) {
      const { status, message } = failure(err);
      if (!stream) return error(res.status(status), message, status);
      await stream.failed({ code: status === 409 ? 'SESSION_CONFLICT' : 'INTERNAL_ERROR',
        message, retryable: status === 500, committed: false });
    } finally {
      stream?.close();
    }
  };
}
