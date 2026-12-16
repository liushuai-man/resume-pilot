import { randomUUID } from 'node:crypto';
import { END, START, StateGraph } from '@langchain/langgraph';
import { loadInterviewSnapshot, saveRunState } from '../../repositories/interview-session.repository';
import type { LangGraphInterviewState, Question } from '../types/interview.types';
import { allowed, createTurnGraphs, turnInput } from './interview-turn.graph';
import type { Decision, TurnGenerators, TurnMode } from './interview-turn.graph';
import type { Persona } from '../../services/interview-persona.service';

export interface Submission {
  revision: number;
  userId: string;
  sessionId: string;
  submissionId: string;
  questionId: string;
  action: 'answer' | 'skip';
  content: string;
}

export interface SessionV2 extends LangGraphInterviewState {
  graphVersion: 'main-v2';
  turnPromptVersion?: string;
  persona?: Persona;
  revision: number;
  mode: TurnMode;
  phase: 'awaiting_answer' | 'awaiting_next' | 'reviewing' | 'ready_to_finish' | 'paused' | 'closed';
  elapsedMs: number;
  activeSince: number | null;
  skipped: string[];
  turnCheckpoint?: {
    version: 1;
    mode: TurnMode;
    submissionId: string;
    decision?: Decision;
    lease?: { id: string; until: number };
  };
  lastCommitted?: string;
  feedback?: string;
}

function requireState(condition: unknown): asserts condition {
  if (!condition) throw new Error('INTERVIEW_STATE_CONFLICT');
}

function verifySession(state: LangGraphInterviewState): asserts state is SessionV2 {
  const candidate = state as Partial<SessionV2>;
  requireState(candidate.graphVersion === 'main-v2' && Number.isSafeInteger(candidate.revision) && Array.isArray(candidate.skipped)
    && (candidate.mode === 'simulation' || candidate.mode === 'coaching'));
}

export function elapsedTime(state: SessionV2, now = Date.now()) {
  return state.elapsedMs + (state.activeSince === null ? 0 : Math.max(0, now - state.activeSince));
}

function stopClock(state: SessionV2) {
  state.elapsedMs = elapsedTime(state);
  state.activeSince = null;
}

function endSession(state: SessionV2) {
  stopClock(state);
  state.isFinished = true;
  state.phase = state.answers.some(a => !state.skipped.includes(a.questionId)) ? 'ready_to_finish' : 'closed';
  delete state.turnCheckpoint;
}

function commit(state: SessionV2, decision: Decision, last: Question) {
  state.lastCommitted = state.turnCheckpoint!.submissionId;
  delete state.turnCheckpoint;
  if (decision.action === 'finish') {
    endSession(state);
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
    topic: follow ? last.topic : plan?.topic,
    dimensionKeys: follow ? [...last.dimensionKeys] : [key],
    followUpFrom: follow ? last.id : undefined,
  });
  state.askedQuestionTypes[type]++;
  state.phase = 'awaiting_answer';
}

type SessionKey = { userId: string; sessionId: string };
type Lifecycle = SessionKey & { kind: 'pause' | 'unpause' | 'finish'; revision: number };
type Command = ({ kind: 'submit' } & Submission)
  | Lifecycle
  | ({ kind: 'continue'; submissionId?: string } & SessionKey);

async function load(key: SessionKey) {
  const { state, summary } = await loadInterviewSnapshot(key.userId, key.sessionId, 'main-v2');
  verifySession(state);
  requireState(state.userId === key.userId);
  return { state, summary };
}

type Snapshot = Awaited<ReturnType<typeof load>>;
function save(key: SessionKey, snapshot: Snapshot) {
  return saveRunState(key.userId, key.sessionId, snapshot.state, snapshot.summary);
}

function receipt(state: SessionV2, command: Submission, duplicate: boolean) {
  const { submissionId, questionId, action, content } = command;
  const answer = state.answers.find(a => a.submissionId === submissionId);
  requireState(answer?.questionId === questionId && answer.content === content.trim()
    && state.skipped.includes(questionId) === (action === 'skip'));
  return { submissionId, questionId, phase: state.phase, revision: state.revision, duplicate };
}

async function record(command: Submission) {
  const { submissionId, questionId, action } = command;
  const content = command.content.trim();
  requireState(submissionId && questionId && (action === 'skip' ? !content : action === 'answer' && content));
  const snapshot = await load(command);
  const { state } = snapshot;
  if (state.answers.some(a => a.submissionId === submissionId)) return receipt(state, command, true);
  requireState(command.revision === state.revision && state.phase === 'awaiting_answer' && !state.turnCheckpoint && !state.isFinished
    && state.questions[state.currentQuestionIndex]?.id === questionId);
  state.answers.push({ questionId, submissionId, content });
  if (action === 'skip') state.skipped.push(questionId);
  state.currentQuestionIndex++;
  state.phase = 'awaiting_next';
  state.turnCheckpoint = { version: 1, mode: state.mode, submissionId };
  if (await save(command, snapshot)) return receipt(state, command, false);
  return receipt((await load(command)).state, command, true);
}

async function transition(command: Lifecycle) {
  const snapshot = await load(command);
  const { state } = snapshot;
  requireState(state.mode === 'simulation');
  const terminal = state.phase === 'ready_to_finish' || state.phase === 'closed';
  if ((command.kind === 'pause' && state.phase === 'paused')
    || (command.kind === 'unpause' && state.phase === 'awaiting_answer')
    || (command.kind === 'finish' && terminal)) return state;
  requireState(!terminal && state.revision === command.revision);
  if (command.kind === 'pause') {
    requireState(state.phase === 'awaiting_answer');
    stopClock(state);
    state.phase = 'paused';
  } else if (command.kind === 'unpause') {
    requireState(state.phase === 'paused');
    state.activeSince = Date.now();
    state.phase = 'awaiting_answer';
  } else {
    requireState(['awaiting_answer', 'awaiting_next', 'paused'].includes(state.phase));
    endSession(state);
  }
  requireState(await save(command, snapshot));
  return state;
}

function pending(state: SessionV2) {
  const checkpoint = state.turnCheckpoint;
  const last = state.questions[state.currentQuestionIndex - 1];
  const answer = state.answers.at(-1);
  requireState(state.phase === 'awaiting_next' && !state.isFinished && last && answer?.questionId === last.id
    && checkpoint?.version === 1 && checkpoint.mode === state.mode
    && answer.submissionId && answer.submissionId === checkpoint.submissionId);
  return { checkpoint, last, input: turnInput(state, last, state.skipped) };
}

export function createSessionGraph(generators: TurnGenerators) {
  const turns = createTurnGraphs(generators);
  type Parent = {
    command: Command;
    ack: ReturnType<typeof receipt> | null;
    result: SessionV2 | null;
    pendingId: string | null;
  };

  async function decide({ command }: Parent): Promise<Partial<Parent>> {
    requireState(command.kind === 'continue');
    const snapshot = await load(command);
    const { state } = snapshot;
    if (state.phase !== 'awaiting_next') {
      requireState(!state.turnCheckpoint && ['awaiting_answer', 'reviewing', 'ready_to_finish', 'closed'].includes(state.phase));
      requireState(command.submissionId === undefined || command.submissionId === state.lastCommitted);
      return { result: state };
    }
    const { checkpoint, input } = pending(state);
    const pendingId = checkpoint.submissionId;
    requireState(command.submissionId === undefined || command.submissionId === pendingId);
    if (checkpoint.decision !== undefined) return { pendingId };

    // Claim this generation before invoking the model. The serialized claim
    // fences off stale workers even if another process takes over after expiry.
    const now = Date.now();
    if (checkpoint.lease && checkpoint.lease.until > now) throw new Error('INTERVIEW_NODE_ALREADY_RUNNING');
    checkpoint.lease = { id: randomUUID(), until: now + 120_000 };
    if (!await save(command, snapshot)) throw new Error('INTERVIEW_STATE_CONFLICT');
    const claimed = JSON.stringify(state);
    try {
      const { decision } = await turns[state.mode].invoke({ input, decision: null });
      requireState(decision && allowed(state.mode, input, decision));
      checkpoint.decision = decision.action === 'finish' ? { action: 'finish' }
        : { action: decision.action, content: decision.content };
    } catch (error) {
      delete checkpoint.lease;
      await save(command, { state, summary: claimed });
      throw error;
    }
    delete checkpoint.lease;
    requireState(await save(command, { state, summary: claimed }));
    return { pendingId };
  }

  async function publish({ command, pendingId, result }: Parent): Promise<Partial<Parent>> {
    if (result) return { result };
    const snapshot = await load(command);
    const { state } = snapshot;
    if (state.lastCommitted === pendingId && !state.turnCheckpoint) return { result: state };
    const { checkpoint, last, input } = pending(state);
    requireState(checkpoint.submissionId === pendingId && checkpoint.decision
      && allowed(state.mode, input, checkpoint.decision));
    commit(state, checkpoint.decision, last);
    if (await save(command, snapshot)) return { result: state };
    const latest = await load(command);
    requireState(latest.state.lastCommitted === pendingId && !latest.state.turnCheckpoint);
    return { result: latest.state };
  }

  // A ends the submit request. Only an explicit continuation may run B and C.
  const graph = new StateGraph<Parent>({ channels: { command: null, ack: null, result: null, pendingId: null } })
    .addNode('record', async ({ command }) => {
      requireState(command.kind === 'submit');
      return { ack: await record(command) };
    })
    .addNode('decide', decide)
    .addNode('transition', async ({ command }) => {
      requireState(command.kind !== 'submit' && command.kind !== 'continue');
      return { result: await transition(command) };
    })
    .addNode('commit', publish)
    .addConditionalEdges(START, ({ command }) => command.kind, {
      submit: 'record', continue: 'decide', pause: 'transition', unpause: 'transition', finish: 'transition',
    })
    .addEdge('transition', END)
    .addEdge('record', END)
    .addEdge('decide', 'commit').addEdge('commit', END).compile();

  function invoke(command: Command) {
    return graph.invoke({ command, result: null, ack: null, pendingId: null });
  }

  async function submit(command: Submission) {
    const { ack } = await invoke({ ...command, kind: 'submit' });
    requireState(ack);
    return ack;
  }

  async function resume(userId: string, sessionId: string, submissionId?: string): Promise<SessionV2> {
    const { result } = await invoke({ kind: 'continue', userId, sessionId, submissionId });
    requireState(result);
    return result;
  }

  async function control(command: Lifecycle) {
    const { result } = await invoke(command);
    requireState(result);
    return result;
  }

  return { submit, resume, control };
}
