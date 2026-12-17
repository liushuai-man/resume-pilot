import request from '@/utils/request';
import { postSse, type SseEnvelope } from './sse-client';

export interface Question {
  topic?: string;
  id: string;
  content: string;
  section: string;
  sectionKey: string;
  isIntroduction?: boolean;
  dimensionKeys: string[];
}

export interface Answer {
  questionId: string;
  content: string;
  submissionId?: string;
}

export interface QuestionEvaluation {
  questionId: string;
  score: number;
  feedback?: string;
  strengths?: string[];
  weaknesses?: string[];
  knowledgeGap?: string[];
  followUpSuggestion?: string;
}

export interface InterviewDimensionScore {
  key: string;
  label: string;
  score: number;
  weight: number;
  questionCount: number;
  evidence?: Array<{ questionId: string; answerExcerpt: string; rationale: string }>;
}

export interface SimulationReview {
  version: string;
  impressions: Array<{ questionId: string; quote: string; text: string }>;
  plan: Array<{ questionId: string; goal: string; exercise: string }>;
  items: Array<{ questionId: string; intent: string; outline: string;
    checks: Array<{ resumeQuote: string; answerQuote: string }> }>;
}

export interface InterviewReportData {
  review?: SimulationReview;
  questions?: Array<Question & { followUpFrom?: string }>;
  answers?: Answer[];
  skipped?: string[];
  overallScore: number;
  introductionEvaluation?: string;
  strengths: string[];
  weaknesses: string[];
  suggestions: string[];
  dimensionScores: InterviewDimensionScore[];
  questionEvaluations: QuestionEvaluation[];
  answeredCount?: number;
  candidateProfile?: { skills?: Record<string, unknown> };
  interviewContext?: { personalization?: { resultIds: string[]; focus?: string }; resume?: { title: string }; jobProfile?: { jobTitle: string; version: number } | null; interviewer?: { name: string; traits: string } };
  reportVersion?: string;
  rubricVersion?: string;
  evaluationAudit?: { modelVersion: string; promptVersion: string; rubricVersion: string; modelCallCount: number; reusedCheckpoint: boolean; durationMs: number };
}

export interface InterviewResult {
  run?: { session_id: string; revision: number } | null;
  id: string;
  user_id: string;
  resume_id: string;
  position: string;
  score: number;
  report: InterviewReportData | null;
  status: 'generating' | 'completed' | 'failed';
  error_message?: string | null;
  current_node?: string | null;
  failed_node?: string | null;
  pipeline_state?: Record<string, 'pending' | 'running' | 'succeeded' | 'failed'>;
  evaluation_input_hash?: string | null;
  completed_at?: string | null;
  created_at: string;
  updated_at: string;
  resume?: {
    id: string;
    title: string;
  };
}

export interface StartInterviewResponse {
  sessionId: string;
  firstQuestion: Question;
  context: {
    position: string;
    resumeTitle: string;
    resumeContent?: import('@/types/resume').Resume['content'];
    jobProfile: { id: string; version: number; jobTitle: string } | null;
    rubric: { version: string; mode: 'general' | 'job_profile' };
  };
}

export interface SubmitAnswerResponse {
  isFinished: boolean;
  questionId: string;
  duplicate: boolean;
}

export interface ActiveInterviewSession {
  sessionId: string;
  resumeId: string;
  targetPosition: string;
  maxQuestions: number;
  minQuestions: number;
  questionCountMode: 'fixed' | 'adaptive';
  questions: Question[];
  answers: Answer[];
  currentQuestion: Question | null;
  isFinished: boolean;
  nextQuestionPending: boolean;
  context: StartInterviewResponse['context'];
}

export type FinishInterviewResponse = InterviewResult;

export type InterviewStreamOperation =
  | {
      operation: 'start';
      resumeId: string;
      targetPosition?: string;
      questionCount?: number;
      jobProfileId?: string;
      practiceTopic?: string;
    }
  | { operation: 'next_question'; sessionId: string }
  | { operation: 'finish'; sessionId: string };

export const interviewApi = {
  getActiveSession: async (id: string): Promise<ActiveInterviewSession> => {
    const response = await request.get<{ code: number; message: string; data: ActiveInterviewSession | null }>(`/interview/sessions/${id}`);
    if (response.code !== 200 || !response.data) {
      throw Object.assign(new Error(response.message || '恢复面试会话失败'), { statusCode: response.code });
    }
    return response.data;
  },
  // 开始面试
  startInterview: async (
    resumeId: string,
    targetPosition?: string,
    questionCount?: number,
    jobProfileId?: string,
    practiceTopic?: string
  ): Promise<StartInterviewResponse> => {
    const response: any = await request.post('/interview/start', {
      resumeId,
      targetPosition,
      questionCount,
      jobProfileId,
      practiceTopic,
    });
    return response.data || response;
  },

  // 提交答案
  submitAnswer: async (
    sessionId: string,
    answer: string,
    submissionId: string
  ): Promise<SubmitAnswerResponse> => {
    const response: any = await request.post('/interview/answer', {
      sessionId,
      answer,
      submissionId,
    });
    return response.data || response;
  },

  getNextQuestion: async (sessionId: string): Promise<Question | null> => {
    const response: any = await request.post('/interview/next-question', { sessionId });
    return response.data?.question || null;
  },

  // 完成面试
  finishInterview: async (
    sessionId: string
  ): Promise<FinishInterviewResponse> => {
    const response: any = await request.post('/interview/finish', {
      sessionId,
    });
    return response.data || response;
  },

  // 获取面试结果列表
  getInterviewResults: async (): Promise<InterviewResult[]> => {
    const response: any = await request.get('/interview/results');
    return response.data || response;
  },

  // 获取单个面试结果详情
  getInterviewResult: async (id: string): Promise<InterviewResult> => {
    const response: any = await request.get(`/interview/results/${id}`);
    return response.data || response;
  },

  // 删除面试结果
  deleteInterviewResult: async (id: string): Promise<void> => {
    await request.delete(`/interview/results/${id}`);
  },
  retryInterviewReport: async (id: string): Promise<InterviewResult> => {
    const response: any = await request.post(`/interview/results/${id}/retry`);
    return response.data || response;
  },
  retryInterviewNode: async (id: string, nodeKey: string, expectedInputHash: string): Promise<InterviewResult> => {
    const response: any = await request.post(`/interview/results/${id}/retry-node`, { nodeKey, expectedInputHash });
    return response.data || response;
  },
  streamOperation: async (
    operation: InterviewStreamOperation,
    onEvent: (event: SseEnvelope) => void,
    signal?: AbortSignal
  ): Promise<void> => {
    await postSse({ path: '/interview/streams', body: operation, onEvent, signal });
  },
};
