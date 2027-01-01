import { scanResumeComponents } from './resume-components';

const themes = ['classic', 'sidebar', 'modern', 'minimal'] as const;
export type MarkdownTheme = typeof themes[number];
export interface MarkdownDraft {
  version: 1;
  source: string;
  theme: MarkdownTheme;
  page: { fontSize: number; margin: number };
}

export function blankMarkdown(): MarkdownDraft {
  return { version: 1, source: '', theme: 'classic', page: { fontSize: 15, margin: 38 } };
}

export type MarkdownPreview =
  | MarkdownDraft
  | { error: string };

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function bounded(value: unknown, min: number, max: number, fallback: number) {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(min, Math.min(max, value)) : fallback;
}

export function readMarkdown(input: unknown): MarkdownPreview | undefined {
  if (input === undefined) return undefined;
  if (!record(input) || input.version !== 1 || typeof input.source !== 'string') {
    return { error: '无法识别此简历格式，请使用兼容版本打开。' };
  }
  const page = record(input.page) ? input.page : {};
  return {
    version: 1,
    source: input.source,
    theme: themes.find(theme => theme === input.theme) ?? 'classic',
    page: {
      fontSize: bounded(page.fontSize, 12, 20, 15),
      margin: bounded(page.margin, 20, 72, 38),
    },
  };
}

export type ResumeBlock =
  | { kind: 'text'; text: string }
  | { kind: 'tags'; tags: string[] }
  | { kind: 'row'; left: ResumeBlock[]; right: ResumeBlock[] }
  | { kind: 'center'; children: ResumeBlock[] };

interface Layout {
  ok: true;
  header: ResumeBlock[];
  main: ResumeBlock[];
  sidebar?: { side: 'left' | 'right'; children: ResumeBlock[] };
}

export function parseResumeMarkdown(source: string) {
  const result = scanResumeComponents(source);
  if (!result.ok) return result;
  const { components } = result;
  const layout: Layout = { ok: true, header: [], main: [] };
  let index = 0;

  // Consume sorted ranges once. Only root-level regions can leave the current flow.
  function blocks(start: number, end: number): ResumeBlock[] {
    const output: ResumeBlock[] = [];
    function appendText(until: number) {
      const text = source.slice(start, until);
      if (text.trim()) output.push({ kind: 'text', text });
    }
    while (index < components.length && components[index].start < end) {
      const node = components[index++];
      appendText(node.start);
      const { contentStart, contentEnd, divider } = node;
      if (node.kind === 'row' && divider) {
        output.push({
          kind: 'row',
          left: blocks(contentStart, divider.start),
          right: blocks(divider.end, contentEnd),
        });
      } else if (node.kind === 'tags') {
        const tags = source.slice(contentStart, contentEnd)
          .split(/[|\r\n]/).map(tag => tag.trim()).filter(Boolean);
        output.push({ kind: 'tags', tags });
      } else {
        const children = blocks(contentStart, contentEnd);
        switch (node.kind) {
          case 'header': layout.header = children; break;
          case 'sidebar': layout.sidebar = { side: node.side ?? 'left', children }; break;
          case 'center': output.push({ kind: 'center', children }); break;
          case 'main': output.push(...children); break;
        }
      }
      start = node.end;
    }
    appendText(end);
    return output;
  }

  layout.main = blocks(0, source.length);
  return layout;
}
