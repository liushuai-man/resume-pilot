import assert from 'node:assert/strict';
import test from 'node:test';
import { scanResumeComponents, sidebarEdit } from './resume-components';

function apply(source: string, side: 'left' | 'right' | null) {
  const result = sidebarEdit(source, side);
  assert.ok(result.ok);
  if (!result.edit) return source;
  const { start, end, text } = result.edit;
  return source.slice(0, start) + text + source.slice(end);
}

test('侧栏换边只替换方向，保留缩进、换行与同名正文', () => {
  const text = '📄 left\r\n  ::: sidebar\tleft  \r\nleft\r\n:::\r\n结尾';
  assert.equal(apply(text, 'right'), text.replace('\tleft', '\tright'));
  assert.equal(apply(text, 'left'), text);
});

test('移除侧栏保留内部嵌套组件、空行和其余区域', () => {
  const header = '::: header\n# 林\n:::\n';
  const body = '\n::: tags\nReact | Vue\n:::\n\n';
  const main = '::: main\n工作经历\n:::';
  const text = header + '::: sidebar\n' + body + ':::\n' + main;
  assert.equal(apply(text, null), header + body + main);
  assert.equal(apply(text, 'right'), text.replace('sidebar', 'sidebar right'));
  const result = scanResumeComponents(text);
  assert.ok(result.ok);
  assert.deepEqual(result.components.map(c => c.kind), ['header', 'sidebar', 'tags', 'main']);
});

test('普通 Markdown 可追加空侧栏，不引入示例内容', () => {
  assert.equal(apply('', 'left'), '::: sidebar left\n\n:::');
  assert.equal(apply('A\r\nB', 'right'), 'A\r\nB\r\n::: sidebar right\r\n\r\n:::');
  assert.equal(apply('A', null), 'A');
});

test('代码围栏、缩进代码和行内符号不会被当作页面区域', () => {
  const text = [
    '````md', '```', '::: sidebar right', '````',
    '~~~', ':::', '~~~', '    ::: header', '正文 ::: sidebar',
  ].join('\n');
  assert.deepEqual(scanResumeComponents(text), { ok: true, components: [] });
});

test('无法安全确定区域时报告行号，不生成修改', () => {
  for (const [text, line] of [
    ['::: sidebar\n:::\n::: sidebar', 3],
    ['::: center\n::: main', 2],
    ['# 标题\n::: tags', 2],
    [':::', 1],
    ['::: main left', 1],
    ['::: unknown', 1],
    ['正文\n~~~', 2],
  ] as const) {
    const result = sidebarEdit(text, 'right');
    assert.ok(!result.ok);
    assert.equal(result.line, line);
    assert.ok(!('edit' in result));
  }
});
