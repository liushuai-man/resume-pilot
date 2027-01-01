export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface AIChatRequest {
  sessionId?: string;
  skipMemoryWrite?: boolean;
  interviewReview?: { mode: 'retry' | 'discuss'; question: string; parent?: string; answer: string; evaluation: unknown };
  messages: ChatMessage[];
  resumeContent?: any;
  jobContext?: { title: string; version: number; text: string };
  currentField?: string;
  userId?: string;
  resumeId?: string;
}
