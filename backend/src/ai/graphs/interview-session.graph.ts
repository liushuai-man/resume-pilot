import { randomUUID } from 'node:crypto';
import { END, START, StateGraph } from '@langchain/langgraph';
import { loadInterviewSnapshot, saveRunState } from '../../repositories/interview-session.repository';
import type { LangGraphInterviewState, Question } from '../types/interview.types';
import { allowed, createTurnGraphs, turnInput } from './interview-turn.graph';
import type { Decision, TurnGenerators, TurnMode } from './interview-turn.graph';
import type { Persona } from '../../services/interview-persona.service';
import { coachingVersion, exercise, moveExercise, practiceStages, practiceHint, type Practice } from '../agents/interview/coaching-turn';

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
  practice?: Practice;
  personalization?: { resultIds: string[]; focus?: string };
  graphVersion: 'main-v2';
  turnPromptVersion?: string;
  persona?: Persona;
  revision: number;
  mode: TurnMode;
  phase: 'awaiting_answer' | 'awaiting_next' | 'awaiting_feedback' | 'reviewing' | 'ready_to_finish' | 'paused' | 'closed' | 'completed';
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
    const p = state.practice;
    if (p) {
      const answer = state.answers.at(-1)!;
      p.attempts.push({ questionId: last.id, question: last.content, answer: answer.content,
        stage: practiceStages(p)?.[p.exercise],
        coach: state.persona && { id: state.persona.id, name: state.persona.name, revision: state.persona.revision },
        attemptId: state.lastCommitted, feedback: decision.content, hint: p.hint,
        retry: p.attempts.some(a => a.questionId === last.id),
        model: decision.model ?? 'unknown', promptVersion: state.turnPromptVersion ?? coachingVersion });
    }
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
export type PracticeAction = Practice['actions'][number] & { revision: number };
type PracticeCommand = PracticeAction & SessionKey & { kind: 'practice' };
type Command = ({ kind: 'submit' } & Submission)
  | PracticeCommand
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
  if (state.mode === 'coaching') requireState(action === 'answer' && state.answers.length <= 30);
  if (action === 'skip') state.skipped.push(questionId);
  state.currentQuestionIndex++;
  state.phase = state.mode === 'coaching' ? 'awaiting_feedback' : 'awaiting_next';
  state.turnCheckpoint = { version: 1, mode: state.mode, submissionId };
  if (await save(command, snapshot)) return receipt(state, command, false);
  return receipt((await load(command)).state, command, true);
}

async function practiceAction(command: PracticeCommand) {
  const snapshot = await load(command);
  const { state } = snapshot;
  const p = state.practice;
  const { action, actionId, questionId } = command;
  requireState(state.mode === 'coaching' && p);
  const replay = p.actions.find(a => a.actionId === actionId);
  if (replay) {
    requireState(replay.questionId === questionId && replay.action === action);
    return state;
  }
  requireState(!state.isFinished && state.revision === command.revision && state.questions.at(-1)?.id === questionId);
  if (action === 'hint') {
    requireState(state.phase === 'awaiting_answer' && !p.hint);
    p.hint = practiceHint(p);
  } else {
    requireState(state.answers.length < 30);
    if (action === 'retry') {
      requireState(state.phase === 'reviewing');
      state.currentQuestionIndex--;
    } else {
      if (action === 'advance') {
        requireState(state.phase === 'reviewing' && state.questions.length < state.maxQuestions);
        moveExercise(p, false);
        state.questions.push(exercise(p));
      } else {
        requireState(state.phase === 'awaiting_answer' && p.actions.filter(a => a.action === 'replace').length < 3
          && !p.attempts.some(a => a.questionId === questionId));
        moveExercise(p, true);
        state.questions[state.currentQuestionIndex] = exercise(p);
      }
      delete p.hint;
    }
    delete state.feedback;
    state.phase = 'awaiting_answer';
  }
  p.actions.push({ action, actionId, questionId });
  requireState(await save(command, snapshot));
  return state;
}

async function transition(command: Lifecycle) {
  const snapshot = await load(command);
  const { state } = snapshot;
  if (state.mode === 'coaching' && command.kind === 'finish') {
    requireState(state.practice && command.revision === state.revision
      && ['awaiting_answer', 'reviewing', 'paused'].includes(state.phase));
    stopClock(state);
    state.isFinished = true;
    state.phase = state.practice.attempts.length ? 'completed' : 'closed';
    requireState(await save(command, snapshot));
    return state;
  }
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
  requireState(state.phase === (state.mode === 'coaching' ? 'awaiting_feedback' : 'awaiting_next') && !state.isFinished && last && answer?.questionId === last.id
    && checkpoint?.version === 1 && checkpoint.mode === state.mode
    && answer.submissionId && answer.submissionId === checkpoint.submissionId);
  const input = turnInput(state, last, state.skipped);
  if (state.mode === 'simulation' && last.topic) {
    const related = new Set(state.questions.filter(q => q.topic === last.topic).map(q => q.id));
    input.previousTopicAnswer = state.answers.slice(0, -1).reverse().find(a =>
      related.has(a.questionId) && !state.skipped.includes(a.questionId))?.content.slice(0, 600);
  }
  if (state.practice) {
    const previous = state.practice.attempts.at(-1);
    input.previous = previous?.questionId === last.id ? previous.answer : undefined;
    input.hint = state.practice.hint;
  }
  return { checkpoint, last, input };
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
    if (state.phase !== 'awaiting_next' && state.phase !== 'awaiting_feedback') {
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
        : { action: decision.action, content: decision.content, model: decision.model };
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
      return { result: command.kind === 'practice' ? await practiceAction(command) : await transition(command) };
    })
    .addNode('commit', publish)
    .addConditionalEdges(START, ({ command }) => command.kind, {
      submit: 'record', continue: 'decide', pause: 'transition', unpause: 'transition', finish: 'transition', practice: 'transition',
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

  async function control(command: Lifecycle | PracticeCommand) {
    const { result } = await invoke(command);
    requireState(result);
    return result;
  }

  return { submit, resume, control };
}
