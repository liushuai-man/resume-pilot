import { useMemo, useRef, useState } from 'react';
import { ArrowLeft, Blocks, FileText, ListTree, Printer, SlidersHorizontal, Undo2, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import CrudButton from '@/components/common/CrudButton';
import { A4_PAGE_WIDTH, DocumentPreview } from '@/components/preview/DocumentPreview';
import { printResume } from '@/components/preview/PrintDocument';
import { useMarkdownDraft } from '@/hooks/useMarkdownDraft';
import type { Resume } from '@/types/resume';
import type { ResumeDocument } from '@/types/resume-document';
import { scanResumeComponents, sidebarEdit } from '@/utils/resume-components';
import type { MarkdownDraft, MarkdownTheme } from '@/utils/resume-markdown';
import { blockEdit, componentEdit, components, snippets } from '@/utils/markdown-tools';
import styles from './MarkdownEditor.module.css';

const panels = [
  { label: '大纲', icon: ListTree }, { label: '组件', icon: Blocks },
  { label: '片段', icon: FileText }, { label: '页面', icon: SlidersHorizontal },
] as const;
type Panel = typeof panels[number]['label'];
type Edit = { start: number; end: number; text: string };
const themes = { classic: '松石', sidebar: '深海', modern: '靛蓝', minimal: '墨韵' };

export function MarkdownEditor({ resume, initial, base }: {
  resume: Resume; initial: MarkdownDraft; base: ResumeDocument;
}) {
  const navigate = useNavigate();
  const { draft, update, status, save, guest } = useMarkdownDraft(resume, initial);
  const { markdown, title } = draft;
  const { source, page } = markdown;
  const [panel, setPanel] = useState<Panel | null>(null);
  const [query, setQuery] = useState('');
  const [preview, setPreview] = useState(false);
  const [notice, setNotice] = useState('');
  const [zoom, setZoom] = useState<number>();
  const input = useRef<HTMLTextAreaElement>(null);
  const beforeSidebar = useRef<string>();
  const canvas = useRef<HTMLDivElement>(null);
  const scan = useMemo(() => scanResumeComponents(source), [source]);
  const side = scan.ok ? scan.components.find(node => node.kind === 'sidebar')?.side : undefined;
  const previewDocument = useMemo(() => ({ ...base, title, markdown }), [base, title, markdown]);
  const headings = Array.from(source.matchAll(/^(#{1,6})[ \t]+(.+)$/gm));
  const message = {
    saved: guest ? '已缓存到本机' : '已保存', saving: '保存中…', dirty: '待保存',
    failed: '保存失败，请重试', conflict: '简历已在别处更新，请复制源码后刷新核对',
  }[status];

  function patch(changes: Partial<MarkdownDraft>) {
    setNotice('');
    update({ markdown: { ...markdown, ...changes } });
  }

  function select(start: number, end: number) {
    const field = input.current!;
    field.focus();
    field.setSelectionRange(start, end);
    const line = source.slice(0, start).split('\n').length;
    field.scrollTop = Math.max(0, (line - 3) * parseFloat(getComputedStyle(field).lineHeight));
  }

  function replace(edit: Edit | { error: string }, placeholder = '') {
    if ('error' in edit) return setNotice(edit.error);
    const field = input.current!;
    field.focus();
    field.setSelectionRange(edit.start, edit.end);
    // Keep toolbar edits in the browser's native text undo stack.
    if (document.activeElement !== field || !document.execCommand('insertText', false, edit.text)) {
      field.setRangeText(edit.text, edit.start, edit.end, 'end');
      patch({ source: field.value });
    }
    const offset = edit.text.indexOf(placeholder);
    if (placeholder && offset >= 0) {
      const start = edit.start + offset;
      field.setSelectionRange(start, start + placeholder.length);
    }
    if (window.matchMedia('(max-width: 1100px)').matches) setPanel(null);
  }

  function insert(item: typeof components[number]) {
    const { selectionStart: start, selectionEnd: end } = input.current!;
    replace(componentEdit(source, start, end, item), start === end ? item.text : '');
  }

  function format(mark: string, wrap = false) {
    const { selectionStart: start, selectionEnd: end } = input.current!;
    const text = source.slice(start, end) || '文字';
    const prefix = !wrap && start && source[start - 1] !== '\n' ? '\n' : '';
    replace({ start, end, text: prefix + mark + text + (wrap ? mark : '') }, text);
  }

  function setSide(value: string) {
    const result = sidebarEdit(source, value === 'left' || value === 'right' ? value : null);
    if (!result.ok) return setNotice(result.message);
    if (result.edit) {
      const adding = !side;
      if (adding) beforeSidebar.current = source;
      if (!value && side && beforeSidebar.current !== undefined) {
        const original = beforeSidebar.current;
        const added = sidebarEdit(original, side);
        beforeSidebar.current = undefined;
        if (added.ok && added.edit && source === original + added.edit.text) {
          replace({ start: original.length, end: source.length, text: '' });
          return;
        }
      }
      replace(result.edit);
      if (adding) {
        const pos = result.edit.start + result.edit.text.lastIndexOf('\n:::');
        input.current!.setSelectionRange(pos, pos);
      }
    }
  }

  function adjustZoom(delta: number) {
    const width = canvas.current?.querySelector('.resume-preview-page')?.getBoundingClientRect().width;
    const current = zoom ?? (width ? width / A4_PAGE_WIDTH : 1);
    setZoom(Math.max(.2, Math.min(1.5, current + delta)));
  }

  const settings = <>
    <select aria-label="视觉主题" value={markdown.theme} onChange={e => patch({ theme: e.target.value as MarkdownTheme })}>
      {Object.entries(themes).map(([id, name]) => <option value={id} key={id}>{name}</option>)}
    </select>
    <select aria-label="页面布局" value={side ?? ''} onChange={e => setSide(e.target.value)} disabled={!scan.ok}>
      <option value="">单栏</option><option value="left">左侧栏</option><option value="right">右侧栏</option>
    </select>
  </>;

  return (
    <div className={styles.editor} data-preview={preview}>
      <header className={styles.header}>
        <button aria-label="返回我的简历" onClick={async () => { if (await save()) navigate('/resumes'); }}><ArrowLeft size={18}/></button>
        <input aria-label="简历标题" value={title} onChange={e => update({ title: e.target.value })} onBlur={() => {
          if (!title.trim()) update({ title: '未命名简历' });
        }}/>
        <small className={styles.desktop} role="status">{message}</small>
        <button className={styles.mobile} onClick={() => { setPanel(null); setPreview(!preview); }}>{preview ? '写作' : '预览'}</button>
        <button type="button" aria-label="打印 / 另存为 PDF" title="打印 / 另存为 PDF" disabled={!scan.ok} onClick={() => void printResume(previewDocument)}><Printer size={18}/></button>
        <CrudButton disabled={status === 'saving' || status === 'conflict'} onClick={() => void save()}>保存</CrudButton>
      </header>
      <div className={styles.workspace}>
        <nav aria-label="编辑辅助" className={styles.rail}>
          {panels.map(({ label, icon: Icon }) => (
            <button key={label} aria-pressed={panel === label} onClick={() => setPanel(panel === label ? null : label)}>
              <Icon size={18}/>{label}
            </button>
          ))}
        </nav>
        {panel && <aside className={styles.panel}>
          <div className={styles.heading}><strong>{panel}</strong><button aria-label="收起面板" onClick={() => setPanel(null)}><X size={16}/></button></div>
          {panel === '大纲' && (headings.length ? headings.map(match => (
            <button key={match.index} style={{ paddingLeft: match[1].length * 9 }} onClick={() => {
              select(match.index!, match.index! + match[0].length);
              if (window.innerWidth <= 1100) setPanel(null);
            }}>{match[2]}</button>
          )) : <small>用 # 和空格添加标题</small>)}
          {panel === '组件' && <>
            <input type="search" placeholder="搜索组件" value={query} onChange={e => setQuery(e.target.value)}/>
            {components.filter(item => (item.label + item.kind).includes(query.trim())).map(item => (
              <button key={item.kind} aria-label={`插入${item.label}`} onClick={() => insert(item)}>
                <span className={styles.sample}>{item.sample}</span>{item.label} <small>::: {item.kind}</small>
              </button>
            ))}
          </>}
          {panel === '片段' && snippets.map(([name, text]) => (
            <button key={name} onClick={() => {
              const field = input.current!;
              replace(blockEdit(source, field.selectionStart, field.selectionEnd, text));
            }}>＋ {name}</button>
          ))}
          {panel === '页面' && <>
            <div className={styles.bar}>{settings}</div>
            {(['fontSize', 'margin'] as const).map(key => (
              <label key={key}>{key === 'fontSize' ? '正文字号' : '页边距'} · {page[key]} px
                <input type="range" min={key === 'fontSize' ? 12 : 20} max={key === 'fontSize' ? 20 : 72} value={page[key]}
                  onChange={e => patch({ page: { ...page, [key]: Number(e.target.value) } })}/>
              </label>
            ))}
          </>}
        </aside>}
        <section className={styles.write}>
          <div className={styles.bar} role="toolbar" aria-label="Markdown 工具栏">
            <button onClick={() => format('# ')}>H1</button>
            <button onClick={() => format('## ')}>H2</button>
            <button aria-label="加粗" onClick={() => format('**', true)}><b>B</b></button>
            <button aria-label="斜体" onClick={() => format('*', true)}><i>I</i></button>
            <button onClick={() => format('- ')}>• 列表</button>
            <button onClick={() => insert(components[0])}>左右对齐</button>
            <button onClick={() => insert(components[1])}>标签</button>
            <button onClick={() => setPanel('组件')}>＋ 组件</button>
            <button aria-label="撤销" onClick={() => { input.current!.focus(); document.execCommand('undo'); }}><Undo2 size={15}/></button>
          </div>
          <textarea ref={input} aria-label="Markdown 源码" value={source} spellCheck={false}
            placeholder={'# 姓名\n\n从这里开始写作，或在左侧插入经历片段。'}
            onChange={e => patch({ source: e.target.value })}
            onKeyDown={e => {
              if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); void save(); }
              if (e.key === 'Escape') setPanel(null);
              if (e.key === 'Tab' && !e.shiftKey && scan.ok) {
                const caret = e.currentTarget.selectionEnd;
                const row = scan.components.find(node => node.divider && node.contentStart <= caret && caret <= node.divider.start);
                if (row?.divider) {
                  e.preventDefault();
                  const right = source.slice(row.divider.end, row.contentEnd).trimEnd();
                  e.currentTarget.setSelectionRange(row.divider.end, row.divider.end + right.length);
                }
              }
            }}/>
          <small role="status">{notice || (!scan.ok ? `第 ${scan.line} 行：${scan.message}` : `Markdown · ${source.length} 字符`)}
            <span className={styles.mobile}> · {message}</span>
          </small>
        </section>
        <section className={styles.read}>
          <div className={styles.bar}>
            {panel !== '页面' ? settings : <small>页面设置</small>}
            <div className="flex-1"/>
            <button aria-label="缩小预览" onClick={() => adjustZoom(-.1)}>−</button>
            <button title="适应宽度" onClick={() => setZoom(undefined)}>{zoom ? Math.round(zoom * 100) + '%' : '适应'}</button>
            <button aria-label="放大预览" onClick={() => adjustZoom(.1)}>＋</button>
          </div>
          <div className={styles.canvas} ref={canvas}><DocumentPreview document={previewDocument} scale={zoom} /></div>
        </section>
      </div>
    </div>
  );
}
