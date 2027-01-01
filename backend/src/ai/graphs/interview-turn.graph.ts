import { END, START, StateGraph } from '@langchain/langgraph';
import type { LangGraphInterviewState, Question } from '../types/interview.types';
import type { Persona } from '../../services/interview-persona.service';

export type TurnMode = 'simulation' | 'coaching';
export type Decision =
  | { action: 'finish' }
  | { action: 'next' | 'followup' | 'feedback'; content: string; model?: string };

export interface TurnInput {
  previous?: string;
  previousTopicAnswer?: string;
  turnPromptVersion?: string;
  hint?: string;
  style?: Persona['style'];
  rolePrompt?: string;
  recentShortAnswers: number;
  mainIndex: number;
  position: string;
  resumeExcerpt: string;
  currentTopic: string;
  question: string;
  answer: string;
  topic: string;
  canFollowUp: boolean;
  shouldFinish: boolean;
}

// Injected at composition time. Neither generator receives mutable session state.
export interface TurnGenerators {
  ask: (input: Readonly<TurnInput>) => Promise<Decision>;
  coach: (input: Readonly<TurnInput>) => Promise<string | { content: string; model: string }>;
}

export function mainProgress(state: LangGraphInterviewState, skipped: readonly string[]) {
  const answers = new Map(state.answers.map(a => [a.questionId, a.content.trim()]));
  const main = state.questions.filter(q => q.type !== 'followup');
  const covered = new Set<string>();
  const substantive = new Set<string>();
  for (const q of state.questions) {
    const text = answers.get(q.id);
    if (!text || skipped.includes(q.id)) continue;
    q.dimensionKeys.forEach(key => covered.add(key));
    if (text.length >= 40) substantive.add(q.followUpFrom ?? q.id);
  }
  const answered = main.filter(q => answers.has(q.id)).length;
  const enough = state.questionCountMode === 'adaptive' && answered >= state.minQuestions
    && state.rubricSnapshot.dimensions.every(d => covered.has(d.key))
    && !state.interviewPlan.some(p => p.priority >= 2 && p.askedCount < p.count)
    && substantive.size >= Math.ceil(answered * 0.6);
  return {
    mainIndex: main.length,
    followUpsUsed: state.questions.length - main.length,
    shouldFinish: answered >= state.maxQuestions || enough,
  };
}

export function turnInput(state: LangGraphInterviewState & { persona?: Persona; turnPromptVersion?: string }, last: Question, skipped: string[]): TurnInput {
  const progress = mainProgress(state, skipped);
  const plan = state.interviewPlan.filter(p => p.askedCount < p.count)
    .sort((a, b) => b.priority - a.priority)[0];
  return {
    mainIndex: progress.mainIndex,
    turnPromptVersion: state.turnPromptVersion,
    style: state.persona?.style, rolePrompt: state.persona?.prompt,
    recentShortAnswers: state.answers.slice(-3).filter(a => !skipped.includes(a.questionId) && a.content.length < 40).length,
    position: state.targetPosition,
    resumeExcerpt: state.resumeText.slice(0, 1800),
    currentTopic: last.topic ?? last.section,
    question: last.content,
    answer: state.answers.at(-1)!.content,
    topic: plan?.topic ?? state.targetPosition,
    canFollowUp: !progress.shouldFinish && !skipped.includes(last.id)
      && last.type !== 'followup' && progress.followUpsUsed < 2,
    shouldFinish: progress.shouldFinish,
  };
}

export function allowed(mode: TurnMode, input: TurnInput, decision: Decision) {
  if (decision.action === 'finish') return mode === 'simulation' && input.shouldFinish;
  if (typeof decision.content !== 'string' || !decision.content.trim()) return false;
  if (mode === 'coaching') return decision.action === 'feedback';
  return !input.shouldFinish && (decision.action === 'next'
    || (decision.action === 'followup' && input.canFollowUp));
}

type Turn = { input: TurnInput; decision: Decision | null };

export function createTurnGraphs(generators: TurnGenerators) {
  const simulation = new StateGraph<Turn>({ channels: { input: null, decision: null } })
    .addNode('decide', async ({ input }): Promise<Partial<Turn>> => {
      if (input.shouldFinish) return { decision: { action: 'finish' } };
      const decision = await generators.ask(Object.freeze({ ...input }));
      if (allowed('simulation', input, decision)) return { decision };
      return { decision: { action: 'next', content: `请结合实际经历谈谈${input.topic}。` } };
    })
    .addEdge(START, 'decide').addEdge('decide', END).compile();

  const coaching = new StateGraph<Turn>({ channels: { input: null, decision: null } })
    .addNode('review', async ({ input }): Promise<Partial<Turn>> => {
      const review = await generators.coach(Object.freeze({ ...input }));
      return { decision: { action: 'feedback', ...(typeof review === 'string' ? { content: review } : review) } };
    })
    .addEdge(START, 'review').addEdge('review', END).compile();

  return { simulation, coaching };
}
