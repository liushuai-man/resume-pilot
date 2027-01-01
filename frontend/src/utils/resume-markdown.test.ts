import assert from 'node:assert/strict';
import test from 'node:test';
import { parseResumeMarkdown, readMarkdown } from './resume-markdown';
import { contentToDocument, documentToContent } from './resume-migration';
import { emptyResumeContent } from './emptyResumeContent';

test('主体按源码顺序合并，顶栏和侧栏按区域呈现', () => {
  const source = [
    '前言', '::: sidebar right', '::: tags', 'React | Vue', ':::', ':::',
    '::: main', '正文', ':::', '::: header', '# 张三', ':::', '结尾',
  ].join('\r\n');
  assert.deepEqual(parseResumeMarkdown(source), {
    ok: true,
    header: [{ kind: 'text', text: '# 张三\r\n' }],
    main: ['前言\r\n', '正文\r\n', '结尾'].map(text => ({ kind: 'text', text })),
    sidebar: { side: 'right', children: [{ kind: 'tags', tags: ['React', 'Vue'] }] },
  });
});

test('对齐分隔只在当前组件生效，保留嵌套和代码围栏中的分隔行', () => {
  const source = '::: row\n::: center\n**公司**\n:::\n||\n~~~\n||\n~~~\n:::';
  const result = parseResumeMarkdown(source);
  assert.ok(result.ok);
  assert.deepEqual(result.main, [{
    kind: 'row',
    left: [{ kind: 'center', children: [{ kind: 'text', text: '**公司**\n' }] }],
    right: [{ kind: 'text', text: '~~~\n||\n~~~\n' }],
  }]);
});

test('缺少分隔、重复分隔与不支持的嵌套返回源码行号', () => {
  for (const [source, line] of [
    ['::: row\n正文\n:::', 1],
    ['::: row\n||\n||\n:::', 3],
    ['::: tags\n::: center\n:::\n:::', 2],
    ['::: center\n'.repeat(33), 33],
  ] as const) {
    const result = parseResumeMarkdown(source);
    assert.ok(!result.ok);
    assert.equal(result.line, line);
  }
});

test('主题和页面配置独立于原文，缺省或非法配置使用受限值', () => {
  const source = '📄\r\n# 测试';
  assert.deepEqual(readMarkdown({ version: 1, source, theme: 'other', page: { fontSize: 99, margin: -1 } }), {
    version: 1, source, theme: 'classic', page: { fontSize: 20, margin: 20 },
  });
  assert.equal(readMarkdown(undefined), undefined);
});

test('空源码与未知版本均不会回退到旧版可写表单', () => {
  for (const version of [1, 2]) {
    const doc = contentToDocument({
      ...emptyResumeContent, _markdown: { version, source: '' },
    }, null, 'classic');
    assert.ok(doc.markdown);
    assert.equal('error' in doc.markdown, version !== 1);
    assert.deepEqual(doc.sections, []);
    assert.throws(() => documentToContent(doc), /不能用旧版编辑器覆盖/);
  }
});
