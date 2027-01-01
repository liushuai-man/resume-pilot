import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import type { ResumeDocument } from '@/types/resume-document';
import { notification } from '@/components/common/Notification';
import { DocumentPreview } from './DocumentPreview';
import './print.css';

export function PrintDocument({ resume }: { resume: ResumeDocument }) {
  return (
    <main className="print-document">
      <DocumentPreview document={resume} scale={1} pageGap={0} showPageNumbers={false} printMode />
    </main>
  );
}

const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

async function ready(host: HTMLElement) {
  await frame();
  await Promise.all([
    document.fonts.ready,
    ...Array.from(host.querySelectorAll('img'), async (img) => {
      img.loading = 'eager';
      await img.decode();
    }),
  ]);
  // ResizeObserver repaginates after fonts and images settle.
  await frame();
  await frame();
  if (!host.querySelector('[data-resume-preview-ready="true"] .print-sheet')) {
    throw new Error('Preview unavailable');
  }
}

export async function printResume(resume: ResumeDocument) {
  if (document.getElementById('resume-print')) return;
  const host = document.createElement('div');
  host.id = 'resume-print';
  document.body.appendChild(host);
  const root = createRoot(host);
  const title = document.title;
  let timer: number | undefined;
  try {
    notification.info('在打印窗口选择“另存为 PDF”，使用 A4、无边距并开启背景图形');
    flushSync(() => root.render(<PrintDocument resume={resume} />));
    await Promise.race([
      ready(host),
      new Promise<never>((_, reject) => { timer = window.setTimeout(reject, 20000); }),
    ]);
    document.title = resume.title || '简历';
    window.print();
  } catch {
    notification.error('打印准备失败，请检查图片和字体加载后重试');
  } finally {
    window.clearTimeout(timer);
    document.title = title;
    root.unmount();
    host.remove();
  }
}
