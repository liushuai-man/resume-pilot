import { structuredOutput } from '../../providers/structured-output';
import { createUserLLM } from '../../providers/llm.provider';
import { BATCH_EVALUATE_INTERVIEW_PROMPT } from '../../prompts/interview/evaluate.prompt';
import { Question, Evaluation, Answer } from '../../types/interview.types';

function cleanJson(str: string): string {
  let cleaned = str.trim();
  if (cleaned.startsWith('```json')) cleaned = cleaned.substring(7);
  else if (cleaned.startsWith('```')) cleaned = cleaned.substring(3);
  if (cleaned.endsWith('```'))
    cleaned = cleaned.substring(0, cleaned.length - 3);
  return cleaned.trim();
}

export class EvaluationAgent {
  async evaluateBatch(
    questions: Question[], answers: Answer[], resumeText: string,
    targetPosition: string, rubricSnapshot: unknown, userId?: string, explicitSkip = false
  ): Promise<{ evaluations: Evaluation[]; modelCallCount: number }> {
    const transcript = questions.map((question) => ({
      questionId: question.id, question: question.content, type: question.type,
      dimensionKeys: question.dimensionKeys,
      answer: answers.find((item) => item.questionId === question.id)?.content ?? null,
    }));
    const prompt = await BATCH_EVALUATE_INTERVIEW_PROMPT.format({
      targetPosition, rubricSnapshot: JSON.stringify(rubricSnapshot),
      resumeContent: resumeText.slice(0, 6000), transcript: JSON.stringify(transcript),
    });
    const expected = transcript.filter(item => item.answer !== null).map(item => item.questionId);
    const skipped = explicitSkip ? [] : questions.filter(q => q.isIntroduction && answers.some(
      a => a.questionId === q.id && ['跳过', 'skip'].includes(a.content.trim().toLowerCase())
    )).map(q => q.id);
    let modelCallCount = 0;
    const evaluations = await structuredOutput(async attempt => {
      const llm = await createUserLLM(userId, { temperature: 0.2, maxTokens: attempt ? 8000 : 4000 });
      modelCallCount++;
      return llm.invoke(prompt);
    }, text => validateBatchEvaluations(JSON.parse(cleanJson(text)).evaluations, expected, skipped));
    return { evaluations, modelCallCount };
  }
}

export function validateBatchEvaluations(input: unknown, expectedIds: string[], skippedIntroIds: string[] = []): Evaluation[] {
  if (!Array.isArray(input)) throw new Error('BATCH_EVALUATION_INVALID');
  const seen = new Set<string>();
  const evaluations = input.map((item: any) => {
    if (!expectedIds.includes(item.questionId) || seen.has(item.questionId)) throw new Error('BATCH_EVALUATION_QUESTION_MISMATCH');
    seen.add(item.questionId);
    const score = item.score;
    const minimum = skippedIntroIds.includes(item.questionId) ? 0 : 1;
    if (!Number.isInteger(score) || score < minimum || score > 10) throw new Error('BATCH_EVALUATION_SCORE_INVALID');
    return { questionId: item.questionId, score, feedback: String(item.feedback || ''),
      knowledgeLevel: item.knowledgeLevel, strengths: Array.isArray(item.strengths) ? item.strengths.map(String) : [],
      weaknesses: Array.isArray(item.weaknesses) ? item.weaknesses.map(String) : [],
      knowledgeGap: Array.isArray(item.knowledgeGap) ? item.knowledgeGap.map(String) : [],
      followUpSuggestion: String(item.followUpSuggestion || ''), profileUpdate: item.profileUpdate || null,
      dimensionEvaluations: validateDimensionEvaluations(item.dimensionEvaluations) } as Evaluation;
  });
  if (seen.size !== expectedIds.length || expectedIds.some((id) => !seen.has(id))) throw new Error('BATCH_EVALUATION_INCOMPLETE');
  return evaluations;
}

const DIMENSION_KEYS = new Set(['technical_depth', 'project_articulation', 'communication', 'problem_solving']);
function validateDimensionEvaluations(input: unknown): NonNullable<Evaluation['dimensionEvaluations']> {
  if (input == null) return [];
  if (!Array.isArray(input)) throw new Error('BATCH_EVALUATION_DIMENSION_INVALID');
  const seen = new Set<string>();
  return input.map((item: any) => {
    const key = String(item?.key || '');
    const score = item?.score;
    const rationale = typeof item?.rationale === 'string' ? item.rationale.trim() : '';
    if (!DIMENSION_KEYS.has(key) || seen.has(key)) throw new Error('BATCH_EVALUATION_DIMENSION_INVALID');
    if (!Number.isInteger(score) || score < 1 || score > 10 || !rationale) throw new Error('BATCH_EVALUATION_DIMENSION_INVALID');
    seen.add(key);
    return { key, score, rationale } as NonNullable<Evaluation['dimensionEvaluations']>[number];
  });
}
