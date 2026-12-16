import { randomUUID } from 'node:crypto';
import { END, START, StateGraph } from '@langchain/langgraph';
import { loadInterviewSnapshot, saveInterviewState } from '../../repositories/interview-session.repository';
import type { LangGraphInterviewState, Question } from '../types/interview.types';
import { allowed, createTurnGraphs, turnInput } from './interview-turn.graph';
import type { Decision, TurnGenerators, TurnMode } from './interview-turn.graph';

interface Submission {
  userId: string;
  sessionId: string;
  submissionId: string;
  questionId: string;
  action: 'answer' | 'skip';
  content: string;
}

export interface SessionV2 extends LangGraphInterviewState {
  graphVersion: 'main-v2';
  mode: TurnMode;
  phase: 'awaiting_answer' | 'awaiting_next' | 'reviewing' | 'ready_to_finish';
  skipped: string[];
  turnCheckpoint?: {
    version: 1;
    mode: TurnMode;
    submissionId: string;
    decision?: Decision;
  };
  lastCommitted?: string;
  feedback?: string;
}

function requireState(condition: unknown): asserts condition {
  if (!condition) throw new Error('INTERVIEW_STATE_CONFLICT');
}

function verifySession(state: LangGraphInterviewState): asserts state is SessionV2 {
  const candidate = state as Partial<SessionV2>;
  requireState(candidate.graphVersion === 'main-v2' && Array.isArray(candidate.skipped)
    && (candidate.mode === 'simulation' || candidate.mode === 'coaching'));
}

function commit(state: SessionV2, decision: Decision, last: Question) {
  state.lastCommitted = state.turnCheckpoint!.submissionId;
  delete state.turnCheckpoint;
  if (decision.action === 'finish') {
    state.isFinished = true;
    state.phase = 'ready_to_finish';
    return;
  }
  if (decision.action === 'feedback') {
    state.feedback = decision.content;
    state.phase = 'reviewing';
    return;
  }
  const follow = decision.action === 'followup';
  const plan = state.interviewPlan.filter(p => p.askedCount < p.count)
    .sort((a, b) => b.priority - a.priority)[0];
  const key = plan?.dimensionKey ?? 'technical';
  const type = follow ? 'followup' : key === 'project_articulation' ? 'project' : 'technical';
  const section = follow ? last.sectionKey : type === 'project' ? 'projects' : 'skills';
  if (!follow && plan) plan.askedCount++;
  state.questions.push({
    id: randomUUID(), type, section, sectionKey: section, content: decision.content,
    dimensionKeys: follow ? [...last.dimensionKeys] : [key],
    followUpFrom: follow ? last.id : undefined,
  });
  state.askedQuestionTypes[type]++;
  state.phase = 'awaiting_answer';
}

// Each node reloads the durable boundary. Re-invoking the same command after a
// process restart skips completed nodes, including the model call after B.
export function createSessionGraph(generators: TurnGenerators) {
  const turns = createTurnGraphs(generators);
  type Parent = { command: Submission; result: SessionV2 | null };

  async function advance(command: Submission, step: 'record' | 'decide' | 'commit'): Promise<Partial<Parent>> {
    const { userId, sessionId, submissionId, questionId, action } = command;
    const content = command.content.trim();
    requireState(submissionId && questionId && (action === 'skip' ? !content : action === 'answer' && content));
    const snapshot = await loadInterviewSnapshot(userId, sessionId, 'main-v2');
    const state = snapshot.state;
    verifySession(state);
    const existing = state.answers.find(a => a.submissionId === submissionId);
    if (existing) {
      requireState(existing.questionId === questionId && existing.content === content
        && state.skipped.includes(questionId) === (action === 'skip'));
      if (state.lastCommitted === submissionId) {
        requireState(!state.turnCheckpoint && existing === state.answers.at(-1));
        return { result: state };
      }
    }
    if (step === 'record' && !existing) {
      requireState(state.phase === 'awaiting_answer' && !state.turnCheckpoint && !state.isFinished
        && state.questions[state.currentQuestionIndex]?.id === questionId);
      state.answers.push({ questionId, submissionId, content });
      if (action === 'skip') state.skipped.push(questionId);
      state.currentQuestionIndex++;
      state.phase = 'awaiting_next';
      state.turnCheckpoint = { version: 1, mode: state.mode, submissionId };
    } else {
      const checkpoint = state.turnCheckpoint;
      const last = state.questions[state.currentQuestionIndex - 1];
      requireState(existing && existing === state.answers.at(-1) && last?.id === questionId
        && state.phase === 'awaiting_next' && checkpoint?.version === 1
        && checkpoint.submissionId === submissionId && checkpoint.mode === state.mode);
      if (step === 'record') return { result: null };
      const input = turnInput(state, last, state.skipped);
      if (step === 'decide') {
        if (checkpoint.decision !== undefined) return { result: null };
        const output = await turns[state.mode].invoke({ input, decision: null });
        const candidate: Decision | null = output.decision;
        requireState(candidate && allowed(state.mode, input, candidate));
        checkpoint.decision = candidate.action === 'finish' ? { action: 'finish' }
          : { action: candidate.action, content: candidate.content };
      } else {
        requireState(checkpoint.decision && allowed(state.mode, input, checkpoint.decision));
        commit(state, checkpoint.decision, last);
      }
    }
    requireState(await saveInterviewState(sessionId, state, snapshot.summary, 'main-v2'));
    return { result: step === 'commit' ? state : null };
  }

  const graph = new StateGraph<Parent>({ channels: { command: null, result: null } })
    .addNode('record', ({ command }) => advance(command, 'record'))
    .addNode('decide', ({ command }) => advance(command, 'decide'))
    .addNode('commit', ({ command }) => advance(command, 'commit'))
    .addEdge(START, 'record').addEdge('record', 'decide')
    .addEdge('decide', 'commit').addEdge('commit', END).compile();

  async function resume(userId: string, sessionId: string): Promise<SessionV2> {
    const { state } = await loadInterviewSnapshot(userId, sessionId, 'main-v2');
    verifySession(state);
    if (state.phase !== 'awaiting_next') {
      requireState(!state.turnCheckpoint && ['awaiting_answer', 'reviewing', 'ready_to_finish'].includes(state.phase));
      return state;
    }
    const answer = state.answers.at(-1);
    requireState(answer?.submissionId && answer.submissionId === state.turnCheckpoint?.submissionId);
    const { result } = await graph.invoke({
      command: {
        userId, sessionId, submissionId: answer.submissionId, questionId: answer.questionId,
        action: state.skipped.includes(answer.questionId) ? 'skip' : 'answer',
        content: answer.content,
      },
      result: null,
    });
    requireState(result);
    return result;
  }

  return { graph, resume };
}
