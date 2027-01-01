import { prisma } from '../database/prisma';

export interface TemplateWithImages {
  id: string;
  name: string;
  category: string;
  thumbnail: string | null;
  preview_image: string | null;
  schema: any;
  style_config: any;
  created_at: Date;
  updated_at: Date;
  is_deleted: boolean;
}

export async function getTemplatesWithImages(): Promise<TemplateWithImages[]> {
  const templates = await prisma.template.findMany({
    where: { is_deleted: false },
    orderBy: { created_at: 'desc' },
  });

  const result: TemplateWithImages[] = [];

  for (const template of templates) {
    const schema =
      typeof template.schema === 'string'
        ? JSON.parse(template.schema)
        : template.schema;
    const styleConfig =
      typeof template.style_config === 'string'
        ? JSON.parse(template.style_config)
        : template.style_config;

    result.push({ ...template, schema, style_config: styleConfig });
  }
  return result;
}
