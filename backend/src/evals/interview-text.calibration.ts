import { calibrationAnchors, compareScores, weak, strong, explained, type ScoreObservation } from './interview-score-cases';
import { ChatOpenAI } from '@langchain/openai';
import { prisma } from '../database/prisma';
import { encryptSecret } from '../utils/secret-crypto';
import { askSimulationQuestion, turnPromptVersion } from '../ai/agents/interview/simulation-turn';
import { PracticeCoach, coachingVersion } from '../ai/agents/interview/coaching-turn';
import { EvaluationAgent } from '../ai/agents/interview/evaluation.agent';
import { buildInterviewReport } from '../ai/agents/interview/report-builder';
import { evaluationVersion } from '../services/interview-growth';

// Explicit manual opt-in only. No account lookup, persisted configuration or user data.
if (!process.argv.includes('--send-synthetic-to-deepseek') || !process.env.DEEPSEEK_API_KEY) {
  throw new Error('Explicit DeepSeek opt-in and DEEPSEEK_API_KEY required');
}
const user = 'synthetic-interview';
const model = 'deepseek-chat';
const endpoint = 'https://api.deepseek.com';
const original = globalThis.fetch;
let requests = 0;
const repeatScores = process.argv.includes('--repeat-scores');
const anchored = process.argv.includes('--trial-anchors');
const baseline = process.argv.includes('--compare-scores');
const compare = anchored || baseline;
if ((repeatScores && compare) || (anchored && baseline)) throw new Error('Choose one scoring mode');
const limit = anchored ? 3 : baseline ? 9 : repeatScores ? 4 : 10;
// This pinned LangChain version uses its own fetch. Bind the budget at SDK construction.
type Client = { clientConfig: { fetch?: typeof fetch }; _getClientOptions(options: unknown): unknown };
const prototype = ChatOpenAI.prototype as unknown as Client;
const clientOptions = prototype._getClientOptions;
if (typeof clientOptions !== 'function') throw new Error('SDK_TRANSPORT_UNAVAILABLE');
const transport: typeof fetch = async (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  if (url !== endpoint + '/chat/completions' || requests >= limit) throw new Error('EVAL_REQUEST_BLOCKED');
  requests++;
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  headers.set('Authorization', 'Bearer ' + process.env.DEEPSEEK_API_KEY);
  return original(input, { ...init, headers, redirect: 'error' });
};
prototype._getClientOptions = function (options) {
  this.clientConfig.fetch = transport;
  return clientOptions.call(this, options);
};
const findFirst = prisma.userModelConfig.findFirst;
prisma.userModelConfig.findFirst = async ({ where }: { where: { user_id: string } }) => {
  if (where.user_id !== user) throw new Error('SYNTHETIC_ONLY');
  return { model_name: model, api_key: encryptSecret('synthetic-placeholder'), base_url: endpoint };
};
process.env.INTERVIEW_DETAILED_NEXT_QUESTION = 'true';
const base = {
  mainIndex: 2, recentShortAnswers: 0, position: '后端开发', resumeExcerpt: '虚构项目：练习商城商品查询优化。',
  currentTopic: '查询优化', topic: '团队沟通', question: '你如何优化商品列表查询，效果如何？',
  canFollowUp: true, shouldFinish: false, style: 'precise' as const, turnPromptVersion,
};

const cases = [
  { name: 'vague', answer: weak, expected: 'followup', pattern: /指标|量化|具体|证据|数据|验证|衡量|对比/ },
  { name: 'conflict', answer: '我通过缓存把耗时从20ms降低到50ms。', expected: 'followup', pattern: /20|50|耗时|数值|方向/ },
  { name: 'complete', answer: strong, expected: 'next', pattern: /沟通|协作|同事|团队|协调/ },
  { name: 'budget', answer: weak, expected: 'next', pattern: /沟通|协作|同事|团队|协调/ },
];
const rubric = {
  ...(anchored ? calibrationAnchors : { version: 'interview-rubric-v2-four-dimensions' }),
  mode: 'general' as const,
  dimensions: ['technical_depth', 'project_articulation', 'communication', 'problem_solving'].map((key, i) =>
    ({ key, label: ['技术深度', '项目阐述', '表达沟通', '问题解决'][i], weight: [0.3, 0.25, 0.2, 0.25][i] })) };
console.log({ model, turnPromptVersion, coachingVersion, evaluationVersion, rubric: rubric.version });
let failed = false;
async function run(name: string, fn: () => Promise<{ ok: boolean; detail: unknown }>) {
  const start = Date.now();
  try {
    const result = await fn();
    if (!result.ok) failed = true;
    console.log(JSON.stringify({ name, ...result, ms: Date.now() - start, requests }));
  } catch (cause) {
    failed = true;
    const status = (cause as { status?: number }).status;
    console.log({ name, status, requests, ms: Date.now() - start });
    throw new Error('EVAL_FAILED');
  }
}
try {
  if (!repeatScores && !compare) for (const c of cases) await run(c.name, async () => {
    const decision = await askSimulationQuestion(user, { ...base, answer: c.answer, canFollowUp: c.name !== 'budget' });
    return { ok: decision.action === c.expected && 'content' in decision && c.pattern.test(decision.content), detail: decision };
  });
  if (!repeatScores && !compare) await run('coach', async () => {
    const result = await new PracticeCoach().review(user, { ...base, answer: strong, previous: weak,
      rolePrompt: '温和简洁，关注验证依据。', position: '解释性能优化取舍' });
    return { ok: /索引|压测|P95|200/.test(result.content) && !/\d+分/.test(result.content), detail: result.content };
  });
  const scores: ScoreObservation[] = [];
  const pairs = [['weak', weak], ['strong', strong]];
  const trio = [...pairs, ['explained', explained]];
  const schedule = anchored ? trio : compare ? [...trio, ...trio, ...trio] : repeatScores ? [...pairs, ...pairs] : pairs;
  for (const [name, answer] of schedule) await run(name, async () => {
    const questions = [{ id: 'q1', content: base.question, section: '项目', sectionKey: 'projects',
      type: 'project' as const, dimensionKeys: ['technical_depth', 'project_articulation'] }];
    const answers = [{ questionId: 'q1', content: answer }];
    const { evaluations } = await new EvaluationAgent().evaluateBatch(questions, answers, base.resumeExcerpt, base.position, rubric, user, true);
    const report = buildInterviewReport(questions, answers, evaluations, rubric, { skills: {}, overallLevel: 0 }, 'main-group');
    const technical = evaluations[0].dimensionEvaluations?.find(d => d.key === 'technical_depth')?.score;
    scores.push({ total: report.overallScore, technical });
    if (name === 'explained') {
      const n = scores.length;
      const checks = compareScores(scores[n - 3], scores[n - 2], scores[n - 1]);
      const reference = [0, 70, 90];
      const deltas = scores.slice(-3).map((s, i) => s.total - reference[i]);
      console.log(JSON.stringify({ round: n / 3, checks, reference, deltas }));
      if (!Object.values(checks).every(Boolean)) failed = true;
    }
    const ok = name === 'weak' ? report.overallScore <= 50
      : report.overallScore > scores[scores.length - 2].total && (name === 'explained' || report.overallScore >= 70);
    return { ok,
      detail: { score: report.overallScore, version: report.reportVersion, dimensions: report.dimensionScores.map(d => [d.key, d.score]), feedback: evaluations[0].feedback } };
  });
} catch {
  failed = true;
} finally {
  prototype._getClientOptions = clientOptions;
  prisma.userModelConfig.findFirst = findFirst;
  console.log({ requests, failed });
  if (failed || !requests) process.exitCode = 1;
}
