import request from '@/utils/request';
import { ApiResponse } from '@/types';

export interface AICompleteRequest {
  text: string;
  context?: string;
  targetField?: string;
}

export interface AIPolishRequest {
  text: string;
  targetField?: string;
  tone?: 'professional' | 'concise' | 'creative' | 'formal';
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface AIChatRequest {
  sessionId?: string;
  resumeId?: string;
  messages: ChatMessage[];
  resumeContent?: any;
  currentField?: string;
}

export interface ChatReviewDraft { jobId: string; jobProfileId: string; analysisId: string; requirementIndex: number; text: string; }
export interface ConversationMessage { id: string; role: 'user' | 'assistant'; content: string; status: 'done' | 'streaming' | 'failed'; requestId: string; jobScope?: { jobId: string; jobProfileId: string }; }
export interface Conversation { id: string; title: string; resume_id: string | null; }
export interface AIResponse {
  content: string;
}

export const aiApi = {
  listConversations: (resumeId?: string): Promise<ApiResponse<Conversation[]>> => request.get('/ai/workbench/sessions', { params: { resumeId } }),
  createConversation: (resumeId?: string): Promise<ApiResponse<Conversation>> => request.post('/ai/workbench/sessions', { resumeId }),
  getReviewDraft: (id: string): Promise<ApiResponse<ChatReviewDraft | null>> => request.get('/ai/workbench/sessions/' + encodeURIComponent(id) + '/review-draft'),
  saveReviewDraft: (id: string, draft: Omit<ChatReviewDraft, 'jobProfileId'> | null): Promise<ApiResponse<null>> => request.put('/ai/workbench/sessions/' + encodeURIComponent(id) + '/review-draft', { draft }),
  getConversation: (id: string): Promise<ApiResponse<{ id: string; resumeId: string | null; messages: ConversationMessage[] }>> => request.get('/ai/workbench/sessions/' + encodeURIComponent(id)),
  deleteConversation: (id: string): Promise<ApiResponse<null>> => request.delete('/ai/workbench/sessions/' + encodeURIComponent(id)),

  complete: async (
    data: AICompleteRequest
  ): Promise<ApiResponse<AIResponse>> => {
    return await request.post('/ai/complete', data);
  },

  polish: async (data: AIPolishRequest): Promise<ApiResponse<AIResponse>> => {
    return await request.post('/ai/polish', data);
  },

  chat: async (data: AIChatRequest): Promise<ApiResponse<AIResponse>> => {
    return await request.post('/ai/chat', data);
  },

  chatStream: async (
    data: AIChatRequest | { requestId: string; text: string; jobId?: string; jobProfileId?: string },
    handlers: {
      onDelta: (delta: string) => void;
      onComplete?: (content: string) => void;
    },
    signal?: AbortSignal,
    endpoint = '/ai/chat/stream'
  ): Promise<string> => {
    const baseUrl = `${import.meta.env.VITE_API_BASE_URL || ''}/api`;
    const response = await fetch(`${baseUrl}${endpoint}`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        Accept: 'text/event-stream',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(data),
      signal,
    });

    if (!response.ok || !response.body) {
      throw new Error((await response.text()) || 'AI 流式对话失败');
    }

    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';
    let completed = false;
    let finalContent = '';

    const handleFrame = (frame: string) => {
      const dataLine = frame
        .split(/\r?\n/)
        .find((line) => line.startsWith('data:'));
      if (!dataLine) return;
      const payload = JSON.parse(dataLine.slice(5).trimStart());
      if (payload.type === 'delta' && payload.delta) {
        finalContent += payload.delta;
        handlers.onDelta(payload.delta);
      }
      if (payload.type === 'completed') {
        completed = true;
        finalContent = payload.content || finalContent;
        handlers.onComplete?.(finalContent);
      }
      if (payload.type === 'failed') {
        throw new Error(payload.message || 'AI 流式对话失败');
      }
    };

    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += value;
        const frames = buffer.split(/\r?\n\r?\n/);
        buffer = frames.pop() || '';
        frames.forEach(handleFrame);
      }
      if (buffer.trim()) handleFrame(buffer);
      if (!completed) throw new Error('连接已中断，回复尚未完成，请刷新查看保存状态');
      return finalContent;
    } finally {
      reader.releaseLock();
    }
  },
};

export default aiApi;
