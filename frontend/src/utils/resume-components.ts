type Side = 'left' | 'right';
type Region = 'header' | 'main' | 'sidebar';
type Component = Region | 'row' | 'tags' | 'center';

interface Opening {
  kind: Component;
  line: number;
  start: number;
  contentStart: number;
  markerEnd: number;
  side?: Side;
  divider?: { start: number; end: number };
}

export interface ComponentRange extends Opening {
  contentEnd: number;
  end: number;
}

type ScanResult =
  | { ok: true; components: ComponentRange[] }
  | { ok: false; line: number; message: string };

const marker = /^( {0,3}:::[ \t]*(header|main|sidebar|row|tags|center))(?:[ \t]+(left|right))?[ \t]*$/;
const closing = /^ {0,3}:::[ \t]*$/;

// Half-open UTF-16 ranges match textarea selections. Never normalize line endings.
export function scanResumeComponents(source: string): ScanResult {
  const stack: Opening[] = [];
  const regions = new Set<Component>();
  const components: ComponentRange[] = [];
  let fence: { marker: string; line: number } | undefined;
  let line = 0;

  for (const match of source.matchAll(/[^\r\n]*(?:\r\n?|\n|$)/g)) {
    const raw = match[0];
    if (!raw) break;
    line++;
    const text = raw.replace(/[\r\n]+$/, '');
    const start = match.index!;
    const end = start + raw.length;
    if (fence) {
      const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(text);
      if (close?.[1].startsWith(fence.marker)) fence = undefined;
      continue;
    }
    const code = /^ {0,3}(`{3,}|~{3,})/.exec(text);
    if (code) {
      fence = { marker: code[1], line };
      continue;
    }
    const parent = stack[stack.length - 1];
    if (parent?.kind === 'row' && /^ {0,3}\|\|[ \t]*$/.test(text)) {
      if (parent.divider) return { ok: false, line, message: '左右对齐只能有一个分隔行' };
      parent.divider = { start, end };
      continue;
    }
    if (closing.test(text)) {
      const open = stack.pop();
      if (!open) return { ok: false, line, message: '缺少对应的组件开始标记' };
      if (open.kind === 'row' && !open.divider) {
        return { ok: false, line: open.line, message: '左右对齐需要单独一行 ||' };
      }
      components.push({ ...open, contentEnd: start, end });
      continue;
    }
    if (!/^ {0,3}:::/.test(text)) continue;
    const parts = marker.exec(text);
    if (!parts || (parts[3] && parts[2] !== 'sidebar')) {
      return { ok: false, line, message: '无法识别组件或参数' };
    }
    const kind = parts[2] as Component;
    if (parent?.kind === 'tags') return { ok: false, line, message: '标签内不能嵌套组件' };
    if (stack.length >= 32) return { ok: false, line, message: '组件嵌套过深' };
    if (kind === 'header' || kind === 'main' || kind === 'sidebar') {
      if (stack.length) return { ok: false, line, message: '页面区域不能嵌套' };
      if (regions.has(kind)) return { ok: false, line, message: '页面区域重复' };
      regions.add(kind);
    }
    stack.push({
      kind, line, start, contentStart: end,
      markerEnd: start + parts[1].length,
      side: kind === 'sidebar' ? (parts[3] as Side || 'left') : undefined,
    });
  }
  if (fence) return { ok: false, line: fence.line, message: '请先闭合代码围栏' };
  const unclosed = stack.pop();
  if (unclosed) return { ok: false, line: unclosed.line, message: '组件缺少结束标记' };
  return { ok: true, components: components.sort((a, b) => a.start - b.start) };
}

// Return one replace operation so a toolbar action is a single undo step.
export function sidebarEdit(source: string, side: Side | null) {
  const result = scanResumeComponents(source);
  if (!result.ok) return result;
  const sidebar = result.components.find((node) => node.kind === 'sidebar');
  if (!sidebar) {
    if (!side) return { ok: true, edit: null } as const;
    const newline = source.match(/\r\n?|\n/)?.[0] ?? '\n';
    const prefix = source && !/[\r\n]$/.test(source) ? newline : '';
    const text = prefix + ['::: sidebar ' + side, '', ':::'].join(newline);
    return { ok: true, edit: { start: source.length, end: source.length, text } } as const;
  }
  if (side === sidebar.side) return { ok: true, edit: null } as const;
  const { start, end, contentStart, contentEnd, markerEnd } = sidebar;
  if (!side) {
    return { ok: true, edit: { start, end, text: source.slice(contentStart, contentEnd) } } as const;
  }
  const direction = /left|right/.exec(source.slice(markerEnd, contentStart));
  const from = markerEnd + (direction?.index ?? 0);
  return {
    ok: true,
    edit: { start: from, end: from + (direction?.[0].length ?? 0), text: direction ? side : ' ' + side },
  } as const;
}
