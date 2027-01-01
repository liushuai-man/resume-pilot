import { scanResumeComponents } from './resume-components';

export const components = [
  { kind: 'row', label: '左右对齐', sample: '公司名称          任职时间', text: '公司名称' },
  { kind: 'tags', label: '技能标签', sample: '〔React〕〔Vue〕', text: 'React | Vue' },
  { kind: 'center', label: '居中', sample: '— 居中内容 —', text: '居中内容' },
  { kind: 'header', label: '顶部通栏', sample: '━━━━ 姓名 ━━━━', text: '# 姓名' },
  { kind: 'sidebar', label: '侧栏', sample: '▌ 联系方式', text: '## 联系方式' },
  { kind: 'main', label: '主体', sample: '工作经历 ━━━━━', text: '## 工作经历' },
] as const;

export const snippets = [
  ['个人信息', '# 姓名\n求职方向 · 所在城市\n邮箱 · 电话'],
  ['教育经历', '## 教育经历\n::: row\n**学校名称** · 专业 · 学历\n||\n起止时间\n:::'],
  ['工作经历', '## 工作经历\n::: row\n**公司名称** · 职位\n||\n起止时间\n:::\n- 负责的工作\n- 取得的成果'],
  ['项目经历', '## 项目经历\n### 项目名称\n::: tags\n技术一 | 技术二\n:::\n- 项目职责\n- 实际成果'],
] as const;

export function blockEdit(source: string, start: number, end: number, body: string) {
  const before = start && source[start - 1] !== '\n' ? '\n' : '';
  const after = source[end] === '\n' ? '' : '\n';
  const text = before + body + after;
  const result = scanResumeComponents(source.slice(0, start) + text + source.slice(end));
  if (!result.ok) return { error: `第 ${result.line} 行：${result.message}` };
  const inserted = result.components.filter(node => node.start >= start && node.start < start + text.length);
  if (body.startsWith(':::') && !inserted.length) return { error: '请在代码块外插入组件' };
  return { start, end, text };
}

export function componentEdit(source: string, start: number, end: number, item: typeof components[number]) {
  const selected = source.slice(start, end);
  const body = selected || item.text;
  const marker = item.kind === 'sidebar' ? 'sidebar left' : item.kind;
  const content = item.kind === 'row' ? body + '\n||\n任职时间' : body;
  return blockEdit(source, start, end, `::: ${marker}\n${content}\n:::`);
}
