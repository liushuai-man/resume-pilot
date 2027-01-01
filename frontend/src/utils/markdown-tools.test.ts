import assert from 'node:assert/strict';
import test from 'node:test';
import { blockEdit, componentEdit, components, snippets } from './markdown-tools';
import { parseResumeMarkdown } from './resume-markdown';

test('组件和片段可以直接插入普通正文且不改变选区外内容', () => {
  const source = '📄开头结尾';
  const edits = [
    ...components.map(item => componentEdit(source, 4, 4, item)),
    ...snippets.map(([, body]) => blockEdit(source, 4, 4, body)),
  ];
  for (const edit of edits) {
    assert.ok(typeof edit.text === 'string');
    const result = source.slice(0, edit.start) + edit.text + source.slice(edit.end);
    assert.ok(result.startsWith('📄开头\n'));
    assert.ok(result.endsWith('\n结尾'));
    assert.ok(parseResumeMarkdown(result).ok);
  }
});

test('已有选区作为对齐左侧，保留 Markdown 标记', () => {
  const source = '**公司**';
  const edit = componentEdit(source, 0, source.length, components[0]);
  assert.equal(edit.text, '::: row\n**公司**\n||\n任职时间\n:::\n');
});

test('重复侧栏、区域嵌套或在围栏中插入时不给出替换操作', () => {
  const sidebar = '::: sidebar left\n正文\n:::\n';
  assert.match(componentEdit(sidebar, 0, 0, components[4]).error ?? '', /重复/);
  assert.match(componentEdit(sidebar, 17, 17, components[3]).error ?? '', /嵌套/);
  assert.match(componentEdit('~~~\n\n~~~', 4, 4, components[1]).error ?? '', /代码块/);
});
