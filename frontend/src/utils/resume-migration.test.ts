import test from 'node:test';
import assert from 'node:assert/strict';
import { contentToDocument, documentToContent } from './resume-migration';
import { emptyResumeContent } from './emptyResumeContent';

test('旧文档往返保留隐藏条目、同名自定义节、顺序及主题，不暴露隐藏经历', () => {
  const sections = [
    { id: 'a', type: 'custom', title: '作品', visible: true, order: 0,
      data: [{ id: 'first', title: '海报', tags: ['设计'] }] },
    { id: 'b', type: 'experience', title: '工作经历', visible: false, order: 1,
      data: [{ id: 'private', company: '隐藏公司', description: '不公开' }] },
    { id: 'c', type: 'custom', title: '作品', visible: true, order: 2,
      data: [{ id: 'second', title: '插画' }] },
  ];
  const original = contentToDocument({ ...emptyResumeContent, _documentSections: sections }, null, 'sidebar');
  original.style.primaryColor = '#123456';
  const saved = JSON.parse(JSON.stringify(documentToContent(original)));
  assert.deepEqual(saved.experience, []);
  const restored = contentToDocument(saved, null, 'classic');
  assert.deepEqual(restored.sections, sections);
  assert.deepEqual(restored.layout, original.layout);
  assert.deepEqual(restored.style, JSON.parse(JSON.stringify(original.style)));
});

test('旧文档有意清空全部模块后不重新生成默认模块', () => {
  const original = contentToDocument({ ...emptyResumeContent, _documentSections: [] }, null, 'classic');
  const saved = documentToContent(original);
  assert.deepEqual(contentToDocument(saved, null, 'classic').sections, []);
});

test('旧简历 careerObjective 数组不会导致预览或打印迁移崩溃', () => {
  const document = contentToDocument({ basicInfo: {}, careerObjective: [] } as any, null, 'classic');
  const objective = document.sections.find((item) => item.type === 'objective') as any;
  assert.equal(objective.data.content, '');
});

test('旧简历 careerObjective 对象数组会合并为可打印文本', () => {
  const document = contentToDocument({ basicInfo: {}, careerObjective: [{ content: '后端工程师' }, { description: '平台方向' }] } as any, null, 'classic');
  const objective = document.sections.find((item) => item.type === 'objective') as any;
  assert.equal(objective.data.content, '后端工程师\n平台方向');
});
