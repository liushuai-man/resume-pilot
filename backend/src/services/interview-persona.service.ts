import { z } from 'zod';
import type { InterviewPersona, PrismaClient } from '@prisma/client';
import { prisma } from '../database/prisma';

const table = () => (prisma as PrismaClient).interviewPersona;
export const promptText = z.string().trim().min(1).max(2000);
export const personaFields = z.object({
  name: z.string().trim().min(1).max(24),
  traits: z.string().trim().min(1).max(24),
  style: z.enum(['precise', 'patient', 'direct', 'practical', 'curious']),
  prompt: promptText,
}).strict();
export type Persona = z.infer<typeof personaFields> & { id: string; revision: number; preset: boolean };
const presets: Persona[] = [
  { id: 'chen', name: '陈序', traits: '专业严谨', style: 'precise', prompt: '先确认候选人的目标和约束，再追问判断依据。回答笼统时，要求给出可验证的例子。' },
  { id: 'lin', name: '林知夏', traits: '温和耐心', style: 'patient', prompt: '语气温和，留出思考空间。遇到困难时从熟悉的项目细节切入，每次只问一个问题。' },
  { id: 'zhou', name: '周锐', traits: '犀利直接', style: 'direct', prompt: '直接核实回答中缺乏依据的结论。追问替代方案和失败条件，尊重候选人。' },
  { id: 'shen', name: '沈言', traits: '沉稳务实', style: 'practical', prompt: '关注实际结果和个人责任，区分个人贡献与团队成果，追问业务价值。' },
  { id: 'gu', name: '顾亦辰', traits: '开放启发', style: 'curious', prompt: '适时改变一个场景约束，询问还有哪些可选路径，鼓励比较不同做法。' },
].map(item => ({ ...personaFields.parse({ name: item.name, traits: item.traits, prompt: item.prompt, style: item.style }),
  id: item.id, revision: 1, preset: true }));

function personal(row: InterviewPersona): Persona {
  const { id, revision, name, traits, style, prompt } = row;
  return { id, revision, preset: false, ...personaFields.parse({ name, traits, style, prompt }) };
}

export async function listPersonas(userId: string) {
  const rows = await table().findMany({ where: { user_id: userId, deleted_at: null }, orderBy: { updated_at: 'desc' } });
  return [...presets, ...rows.map(personal)];
}

export async function createPersona(userId: string, input: unknown) {
  return personal(await table().create({ data: { ...personaFields.parse(input), user_id: userId } }));
}

export async function changePersona(userId: string, id: string, revision: number, input: unknown | null) {
  const fields = input === null ? { deleted_at: new Date() } : personaFields.parse(input);
  const result = await table().updateMany({
    where: { user_id: userId, id, revision, deleted_at: null },
    data: { ...fields, revision: { increment: 1 } },
  });
  if (!result.count) throw new Error('INTERVIEW_STATE_CONFLICT');
  return { id, revision: revision + 1 };
}

export async function freezePersona(userId: string, ref?: { id: string; revision: number }, override?: string) {
  let selected = ref ? presets.find(p => p.id === ref.id) : presets[0];
  if (!selected && ref) {
    const row = await table().findFirst({ where: { user_id: userId, id: ref.id, deleted_at: null } });
    if (row) selected = personal(row);
  }
  if (!selected || (ref && selected.revision !== ref.revision)) throw new Error('INTERVIEW_STATE_CONFLICT');
  return { ...selected, prompt: override === undefined ? selected.prompt : promptText.parse(override) };
}
