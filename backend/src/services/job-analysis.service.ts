import type { JobDescription, JobProfile, Prisma, Resume } from '@prisma/client';
import { prisma } from '../database/prisma';
import { JOB_PROFILE_PARSER_VERSION, JOB_PROFILE_PROMPT_VERSION, parseJobDescription } from './job-profile.service';
import { evaluateJobMatch } from './job-match.service';

// Commit the task and its output together. An expired worker must not publish a late result.
async function finish(tx: Prisma.TransactionClient, taskId?: string) {
  if (taskId) await tx.jobTask.update({
    where: { id: taskId, status: 'running' },
    data: { status: 'completed', active_key: null },
  });
}

export async function generateProfile(userId: string, job: JobDescription, taskId?: string) {
  const parsed = await parseJobDescription(userId, job.raw_text);
  return prisma.$transaction(async (transaction: Prisma.TransactionClient) => {
    await finish(transaction, taskId);
    await transaction.jobDescription.update({
      where: { id: job.id, user_id: userId, is_deleted: false },
      data: { title: job.title || parsed.jobTitle },
    });
    const latest = await transaction.jobProfile.findFirst({
      where: { job_description_id: job.id },
      orderBy: { version: 'desc' },
      select: { version: true },
    });
    await transaction.jobProfile.updateMany({
      where: { job_description_id: job.id, status: 'draft' },
      data: { status: 'superseded' },
    });
    return transaction.jobProfile.create({
      data: {
        job_description_id: job.id,
        user_id: userId,
        version: (latest?.version || 0) + 1,
        status: 'draft',
        job_title: parsed.jobTitle,
        seniority: parsed.seniority,
        industry: parsed.industry,
        responsibilities: parsed.responsibilities as unknown as Prisma.InputJsonValue,
        required_skills: parsed.requiredSkills as unknown as Prisma.InputJsonValue,
        preferred_skills: parsed.preferredSkills as unknown as Prisma.InputJsonValue,
        keywords: parsed.keywords,
        confidence: parsed.confidence,
        parser_version: JOB_PROFILE_PARSER_VERSION,
        prompt_version: JOB_PROFILE_PROMPT_VERSION,
        model_name: parsed.modelName,
      },
    });
  });
}

export async function generateMatch(userId: string, profile: JobProfile, resume: Resume, taskId?: string) {
  const result = await evaluateJobMatch(userId, profile, resume.content);
  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    await finish(tx, taskId);
    await tx.jobProfile.findFirstOrThrow({
      where: { id: profile.id, user_id: userId, status: 'confirmed', job_description: { is_deleted: false } },
      select: { id: true },
    });
    await tx.resume.findFirstOrThrow({
      where: { id: resume.id, user_id: userId, is_deleted: false, updated_at: resume.updated_at },
      select: { id: true },
    });
    return tx.jobMatchAnalysis.create({ data: {
      user_id: userId, resume_id: resume.id, resume_updated_at: resume.updated_at, job_profile_id: profile.id,
      score: result.score, dimensions: result.dimensions as unknown as Prisma.InputJsonValue,
      requirements: result.requirements as unknown as Prisma.InputJsonValue, overall_confidence: result.overallConfidence,
      model_name: result.modelName, prompt_version: result.promptVersion, evaluator_version: result.evaluatorVersion,
    }, include: { job_profile: true } });
  });
}
