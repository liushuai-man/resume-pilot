import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { LangGraphInterviewState } from '../ai/types/interview.types';

export const evaluationVersion = 'interview-batch-evaluation-v1';
export const scoringVersion = 'main-group-v1';
const version = z.string().trim().min(1);
const metadata = z.object({
  reportVersion: version,
  rubricVersion: version,
  interviewContext: z.object({ jobProfile: z.object({ id: version, version: z.number().int() }).nullable() }),
  evaluationAudit: z.object({ rubricVersion: version, promptVersion: version, modelVersion: version, scoring: version }),
});

export function comparisonKey(position: string, report: unknown) {
  const parsed = metadata.safeParse(report);
  if (!parsed.success || !position.trim()) return;
  const { reportVersion, rubricVersion, interviewContext, evaluationAudit } = parsed.data;
  if (evaluationAudit.rubricVersion !== rubricVersion) return;
  return createHash('sha256').update(JSON.stringify([position.trim(), interviewContext.jobProfile,
    reportVersion, rubricVersion, evaluationAudit.promptVersion, evaluationAudit.modelVersion,
    evaluationAudit.scoring])).digest('hex');
}

const dimensions = z.object({ dimensionScores: z.array(z.object({
  key: version, score: z.number().min(0).max(100), questionCount: z.number().int().nonnegative(),
  evidence: z.array(z.object({ questionId: version })),
})) });

type Row = { id: string; report: unknown };
export async function personalizePlan(enabled: boolean, session: Pick<LangGraphInterviewState,
  'interviewPlan' | 'rubricSnapshot' | 'jobProfileSnapshot' | 'targetPosition'>,
  modelVersion: string, load: () => Promise<Row[]>) {
  if (!enabled) return;
  const rubricVersion = session.rubricSnapshot.version;
  const expected = comparisonKey(session.targetPosition, {
    reportVersion: 'interview-report-v4-main-group', rubricVersion,
    interviewContext: { jobProfile: session.jobProfileSnapshot },
    evaluationAudit: { rubricVersion, promptVersion: evaluationVersion, scoring: scoringVersion, modelVersion },
  });
  const rows = expected ? (await load()).filter(r => comparisonKey(session.targetPosition, r.report) === expected).slice(0, 2) : [];
  const resultIds = rows.map(r => r.id);
  if (new Set(resultIds).size !== 2) return { resultIds: [] };
  const samples = rows.map(r => dimensions.safeParse(r.report).data?.dimensionScores);
  const candidates = session.interviewPlan.flatMap(item => {
    if (item.askedCount >= item.count) return [];
    const scores = samples.map(sample => sample?.find(d => d.key === item.dimensionKey && d.questionCount && d.evidence.length)?.score);
    const [a, b] = scores;
    return a === undefined || b === undefined ? [] : [{ item, mean: (a + b) / 2 }];
  }).sort((a, b) => a.mean - b.mean);
  if (candidates.length < 2 || candidates[0].mean === candidates[1].mean) return { resultIds };
  const { item } = candidates[0];
  item.priority = Math.max(...session.interviewPlan.map(p => p.priority)) + 1;
  return { resultIds, focus: item.dimensionLabel };
}
