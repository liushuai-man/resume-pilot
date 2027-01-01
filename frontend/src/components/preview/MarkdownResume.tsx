import { useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { parseResumeMarkdown, type MarkdownPreview, type ResumeBlock } from '@/utils/resume-markdown';
import styles from './MarkdownResume.module.css';

function Blocks({ items }: { items: ResumeBlock[] }) {
  return <>{items.map((item, i) => {
    switch (item.kind) {
      case 'text':
        return (
          <ReactMarkdown
            key={i}
            skipHtml
            remarkPlugins={[remarkGfm]}
            components={{
              img: ({ alt }) => <span>{alt}</span>,
              a: ({ children }) => <span className={styles.link}>{children}</span>,
            }}
          >{item.text}</ReactMarkdown>
        );
      case 'center':
        return <div className={styles.center} key={i}><Blocks items={item.children} /></div>;
      case 'tags':
        return (
          <div className={styles.tags} key={i}>
            {item.tags.map((tag, j) => <span key={j}>{tag}</span>)}
          </div>
        );
      case 'row':
        return (
          <div className={styles.row} key={i}>
            <div><Blocks items={item.left} /></div>
            <div><Blocks items={item.right} /></div>
          </div>
        );
    }
  })}</>;
}

interface Props {
  value: MarkdownPreview;
  width: number;
  height: number;
  scale: number;
  thumbnail: boolean;
  printMode: boolean;
}

export function MarkdownResume({ value, width, height, scale, thumbnail, printMode }: Props) {
  const source = 'source' in value ? value.source : '';
  const layout = useMemo(() => parseResumeMarkdown(source), [source]);
  if ('error' in value || !layout.ok) {
    return (
      <div data-resume-print-error role="alert" className="p-4">
        {'error' in value ? value.error : !layout.ok && `第 ${layout.line} 行：${layout.message}`}
        {!thumbnail && <pre className="mt-3 whitespace-pre-wrap break-words">{source}</pre>}
      </div>
    );
  }

  const { header, main, sidebar } = layout;
  return (
    <div
      data-resume-preview-ready="true"
      data-theme-exempt="true"
      className={`resume-preview-page ${styles.paper} ${styles[value.theme]}`}
      style={{
        width, minHeight: height, zoom: scale,
        margin: printMode ? 0 : '8px auto 24px',
        padding: value.page.margin, fontSize: value.page.fontSize,
        ...(thumbnail && { height, overflow: 'hidden' }),
      }}
    >
      {header.length > 0 && <header><Blocks items={header} /></header>}
      <div className={styles.columns} data-side={sidebar?.side}>
        {sidebar && <aside><Blocks items={sidebar.children} /></aside>}
        <article><Blocks items={main} /></article>
      </div>
    </div>
  );
}
