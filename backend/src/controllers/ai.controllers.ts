import { Request, Response } from 'express';
import {
  aiComplete,
  aiPolish,
  AICompleteRequest,
  AIPolishRequest,
} from '../services/ai.service';
import {
  aiChat,
  aiChatStream,
  getSessionSummary,
  AIChatRequest,
} from '../api/ai-chat';
import { success, error } from '../utils/response';
import { workbenchChatService } from '../services/workbench-chat.service';
import { z } from 'zod';
import { prisma } from '../database/prisma';

// Deprecated endpoint compatibility only. New requests always use the user's saved model.
const aiConfig: any = {};

async function legacyRequest(req: Request): Promise<AIChatRequest> {
  const input = z.object({ sessionId: z.string().max(200).optional(), resumeId: z.string().uuid().optional(), currentField: z.string().max(200).optional(), messages: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(20000) })).min(1).max(100) }).parse(req.body);
  const userId = (req as any).user.id as string;
  if (input.sessionId) await assertChatSessionOwnership(input.sessionId, userId);
  const resume = input.resumeId ? await prisma.resume.findFirst({ where: { id: input.resumeId, user_id: userId, is_deleted: false } }) : null;
  if (input.resumeId && !resume) throw Object.assign(new Error('简历不存在或无权访问'), { statusCode: 404 });
  if (input.sessionId) {
    const session = await prisma.chatSession.findUnique({ where: { id: input.sessionId } });
    if ((session.resume_id || null) !== (input.resumeId || null)) throw Object.assign(new Error('会话范围不匹配'), { statusCode: 409 });
  }
  // Legacy history is supplied by the client, so do not use it to write durable memory.
  return { ...input, userId, resumeContent: resume?.content, skipMemoryWrite: true };
}

async function assertChatSessionOwnership(sessionId: string, userId: string) {
  await workbenchChatService.detail(userId, sessionId);
}

export const completeText = async (req: any, res: Response) => {
  try {
    console.log('=== AI补全请求 ===');
    console.log('使用用户默认模型');
    console.log('请求体:', {
      ...req.body,
      text: req.body.text?.substring(0, 50) + '...',
    });

    const { text, context, targetField }: AICompleteRequest = req.body;
    const userId = req.user?.id;

    if (!text || text.trim() === '') {
      return error(res, '请提供需要补全的文本', 400);
    }

    const result = await aiComplete({ text, context, targetField, userId });
    console.log('AI补全成功:', result?.substring(0, 50) + '...');

    return success(res, { content: result }, '补全成功');
  } catch (err: any) {
    console.error('=== AI补全失败 ===');
    console.error('错误名称:', err.name);
    console.error('错误消息:', err.message);
    console.error('错误堆栈:', err.stack);
    if (err.response) {
      console.error('API响应状态:', err.response.status);
      console.error('API响应数据:', err.response.data);
    }
    return error(res, `补全失败: ${err.message}`, 500);
  }
};

export const polishText = async (req: any, res: Response) => {
  try {
    console.log('=== AI润色请求 ===');
    console.log('使用用户默认模型');
    console.log('请求体:', {
      ...req.body,
      text: req.body.text?.substring(0, 50) + '...',
    });

    const { text, targetField, tone }: AIPolishRequest = req.body;
    const userId = req.user?.id;

    if (!text || text.trim() === '') {
      return error(res, '请提供需要润色的文本', 400);
    }

    const result = await aiPolish({ text, targetField, tone, userId });
    console.log('AI润色成功:', result?.substring(0, 50) + '...');

    return success(res, { content: result }, '润色成功');
  } catch (err: any) {
    console.error('=== AI润色失败 ===');
    console.error('错误名称:', err.name);
    console.error('错误消息:', err.message);
    console.error('错误堆栈:', err.stack);
    if (err.response) {
      console.error('API响应状态:', err.response.status);
      console.error('API响应数据:', err.response.data);
    }
    return error(res, `润色失败: ${err.message}`, 500);
  }
};

export const chat = async (req: Request, res: Response) => {
  try {
    console.log('=== AI对话请求 ===');
    console.log('使用用户默认模型');
    console.log('消息数量:', req.body.messages?.length);

    const { messages, resumeContent, currentField, sessionId, userId, resumeId } = await legacyRequest(req);

    if (!messages || messages.length === 0) {
      return error(res, '请提供对话消息', 400);
    }

    const response = await aiChat({
      messages,
      resumeContent,
      currentField,
      sessionId,
      userId,
      resumeId,
      skipMemoryWrite: true,
    });
    console.log('AI对话成功:', response?.substring(0, 50) + '...');

    return success(res, { content: response }, '对话成功');
  } catch (err: any) {
    console.error('=== AI对话失败 ===');
    console.error('错误名称:', err.name);
    console.error('错误消息:', err.message);
    console.error('错误堆栈:', err.stack);
    if (err.response) {
      console.error('API响应状态:', err.response.status);
      console.error('API响应数据:', err.response.data);
    }
    return res.status(err instanceof z.ZodError ? 400 : err.statusCode || 500).json({ code: err instanceof z.ZodError ? 400 : err.statusCode || 500, message: '对话请求失败', data: null });
  }
};

export const chatStream = async (req: Request, res: Response) => {
  const writeEvent = (event: string, data: unknown) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    const { messages, resumeContent, currentField, sessionId, userId, resumeId } = await legacyRequest(req);

    if (!messages || messages.length === 0) {
      return error(res, '请提供对话消息', 400);
    }

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    writeEvent('started', { type: 'started' });
    const content = await aiChatStream(
      { messages, resumeContent, currentField, sessionId, userId, resumeId, skipMemoryWrite: true },
      async (delta) => {
        writeEvent('delta', { type: 'delta', delta });
      }
    );
    writeEvent('completed', { type: 'completed', content });
    res.end();
  } catch (err: any) {
    console.error('=== AI流式对话失败 ===', err);
    if (!res.headersSent) {
      return error(res, `对话失败: ${err.message}`, 500);
    }
    writeEvent('failed', { type: 'failed', message: err.message || 'AI 对话失败' });
    res.end();
  }
};

export const getChatSummary = async (req: Request, res: Response) => {
  try {
    const { sessionId } = req.params;
    const userId = (req as any).user?.id;

    if (!sessionId) {
      return error(res, '请提供会话ID', 400);
    }

    await assertChatSessionOwnership(sessionId, userId);
    const summary = await getSessionSummary(sessionId, userId);
    return success(res, { summary }, '获取摘要成功');
  } catch (err: any) {
    console.error('获取对话摘要失败:', err);
    return error(res, `获取摘要失败: ${err.message}`, 500);
  }
};

export const clearChatSession = async (req: Request, res: Response) => {
  try {
    const { sessionId } = req.params;
    const userId = (req as any).user?.id;

    if (!sessionId) {
      return error(res, '请提供会话ID', 400);
    }

    await assertChatSessionOwnership(sessionId, userId);
    await workbenchChatService.remove(userId, sessionId);
    return success(res, null, '清除会话成功');
  } catch (err: any) {
    console.error('清除会话失败:', err);
    return error(res, `清除会话失败: ${err.message}`, 500);
  }
};

export const testAIConnection = async (req: Request, res: Response) => {
  try {
    console.log('=== AI连接测试 ===');
    console.log('原始配置:', aiConfig.originalProvider);
    console.log('使用配置:', aiConfig.provider);
    console.log('完整配置:', {
      provider: aiConfig.provider,
      model:
        aiConfig.provider === 'mimo'
          ? aiConfig.mimo.model
          : aiConfig.provider === 'deepseek'
            ? aiConfig.deepseek.model
            : aiConfig.openai.model,
      baseURL:
        aiConfig.provider === 'mimo'
          ? aiConfig.mimo.baseURL
          : aiConfig.provider === 'deepseek'
            ? 'https://api.deepseek.com'
            : 'OpenAI 默认',
      hasApiKey: !!(aiConfig.provider === 'mimo'
        ? aiConfig.mimo.apiKey
        : aiConfig.provider === 'deepseek'
          ? aiConfig.deepseek.apiKey
          : aiConfig.openai.apiKey),
    });

    // 列出可能的 API 路径供参考
    const possiblePaths = [
      'https://token-plan-cn.xiaomimimo.com/v1',
      'https://token-plan-cn.xiaomimimo.com/api',
      'https://token-plan-cn.xiaomimimo.com/anthropic',
      'https://token-plan-cn.xiaomimimo.com',
    ];

    return success(
      res,
      {
        provider: aiConfig.provider,
        originalProvider: aiConfig.originalProvider,
        baseURL:
          aiConfig.provider === 'mimo' ? aiConfig.mimo.baseURL : undefined,
        configStatus: 'ok',
        message: '配置加载成功，请尝试不同的 MIMO_API_BASE_URL 值',
        possibleBaseURLs: possiblePaths,
      },
      '测试成功'
    );
  } catch (err: any) {
    console.error('AI连接测试失败:', err);
    return error(res, `测试失败: ${err.message}`, 500);
  }
};

export const polishSection = async (req: any, res: Response) => {
  try {
    const { sectionType, sectionTitle, content, targetField, tone } = req.body;
    const userId = req.user?.id;

    if (!content || content.trim() === '') {
      return error(res, '请提供需要润色的内容', 400);
    }

    const fieldName = targetField || `${sectionTitle}内容`;
    const result = await aiPolish({
      text: content,
      targetField: fieldName,
      tone: tone || 'professional',
      userId,
    });

    return success(res, { result }, '润色成功');
  } catch (err: any) {
    console.error('Section润色失败:', err);
    return error(res, `润色失败: ${err.message}`, 500);
  }
};

export const completeSection = async (req: any, res: Response) => {
  try {
    const { sectionType, sectionTitle, existingContent, context } = req.body;
    const userId = req.user?.id;

    const fieldName = sectionTitle || `${sectionType}模块`;
    const result = await aiComplete({
      text: existingContent || '',
      context: context || '',
      targetField: fieldName,
      userId,
    });

    return success(res, { result }, '补全成功');
  } catch (err: any) {
    console.error('Section补全失败:', err);
    return error(res, `补全失败: ${err.message}`, 500);
  }
};
