import request from '@/utils/request';
import { interviewApi, type InterviewResult, type Answer, type Question } from './interview.api';

export const styles = { precise: '专业严谨', patient: '温和耐心', direct: '犀利直接', practical: '沉稳务实', curious: '开放启发' };
export interface PersonaFields {
  name: string;
  traits: string;
  style: keyof typeof styles;
  prompt: string;
}
export interface Persona extends PersonaFields { id: string; revision: number; preset: boolean }
export interface ActiveRun {
  targetPosition?: string;
  resumeTitle?: string;
  profileVersion?: number;
  answered?: number;
  skipped?: number;
  mode?: 'simulation' | 'coaching';
  session_id: string; phase: string; revision: number; updated_at: string; session: { title: string };
}
export interface Attempt {
  coach?: { name: string }; stage?: string;
  attemptId: string; questionId: string; question: string; answer: string; feedback: string; hint?: string; retry: boolean;
}
export interface PracticeSummary {
  session_id: string; goal: string; summary: string; completed_at: string;
}
export type PracticeAction = 'hint' | 'replace' | 'advance' | 'retry';
export interface Run {
  mode?: 'simulation' | 'coaching';
  summaryId?: string;
  personalization?: { resultIds: string[]; focus?: string };
  practice?: { stages?: string[]; goal: string; hint?: string; attempts: Attempt[]; replacementsLeft: number };
  sessionId: string;
  phase: 'awaiting_answer' | 'awaiting_next' | 'awaiting_feedback' | 'reviewing' | 'paused' | 'ready_to_finish' | 'closed' | 'completed' | 'failed' | 'generating';
  revision: number;
  resultId?: string;
  elapsedMs: number;
  targetPosition: string;
  resumeTitle: string;
  interviewer?: Omit<PersonaFields, 'prompt'>;
  currentQuestion: (Question & { followUpFrom?: string }) | null;
  questions: Question[];
  answers: Answer[];
  skipped: string[];
  pendingSubmissionId?: string;
  progress: { mainIndex: number; mainLimit: number; mainMin: number; followUpsUsed: number };
}
export type TrainingPlan = 'project' | 'decisions' | 'outcomes';
export type StartInput = { mode: 'coaching'; goal: string; plan?: TrainingPlan; personaRef?: { id: string; revision: number } } | {
  personalized?: boolean;
  resumeId: string; jobProfileId?: string; questionCount?: number;
  personaRef: { id: string; revision: number }; override?: string; practiceTopic?: string;
};
const base = '/interview/v2';
const get = async <T>(path: string) => (await request.get<{ data: T }>(base + path)).data;
const post = async <T>(path: string, payload: unknown) => (await request.post<{ data: T }>(base + path, payload)).data;
export const runs = {
  capabilities: () => get<{ enabled: boolean; detailed: boolean; coaching?: boolean }>('/capabilities'),
  summaries: () => get<PracticeSummary[]>('/practice-summaries'),
  summary: (id: string) => get<PracticeSummary & { attempts: Attempt[] }>('/practice-summaries/' + encodeURIComponent(id)),
  practice: (s: Run, action: PracticeAction) => post<Run>('/sessions/' + s.sessionId + '/practice-actions', {
    action, actionId: crypto.randomUUID(), revision: s.revision, questionId: s.currentQuestion?.id,
  }),
  personas: () => get<Persona[]>('/personas'),
  create: (fields: PersonaFields) => post<Persona>('/personas', fields),
  update: (p: Persona, fields: PersonaFields) => request.patch(base + '/personas/' + p.id, { ...fields, revision: p.revision }),
  remove: (p: Persona) => request.delete(base + '/personas/' + p.id, { data: { revision: p.revision } }),
  list: () => get<ActiveRun[]>('/sessions'),
  start: (payload: StartInput & { startKey: string }) => post<Run>('/start', payload),
  read: (id: string) => get<Run>('/sessions/' + encodeURIComponent(id)),
  control: (s: Run, action: 'pause' | 'resume') => post<Run>('/sessions/' + s.sessionId + '/' + action, { revision: s.revision }),
  answer: (s: Run, submissionId: string, text: string, skip: boolean) => post<{ submissionId: string }>('/answer', {
    sessionId: s.sessionId, revision: s.revision, questionId: s.currentQuestion?.id, submissionId,
    action: skip ? 'skip' : 'answer', answer: skip ? undefined : text,
  }),
  next: (sessionId: string, submissionId: string) => post<Run>('/next-question', { sessionId, submissionId }),
  finish: (s: Pick<Run, 'sessionId' | 'revision'>) => post<Run>('/finish', { sessionId: s.sessionId, revision: s.revision }),
};

export async function retryReport(result: InterviewResult) {
  if (result.run) {
    await runs.finish({ sessionId: result.run.session_id, revision: result.run.revision });
    return interviewApi.getInterviewResult(result.id);
  }
  return result.failed_node && result.evaluation_input_hash
    ? interviewApi.retryInterviewNode(result.id, result.failed_node, result.evaluation_input_hash)
    : interviewApi.retryInterviewReport(result.id);
}
