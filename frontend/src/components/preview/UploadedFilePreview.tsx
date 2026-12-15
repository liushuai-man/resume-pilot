import { useState } from 'react';
import { Button, Loader } from '@mantine/core';
import type { Resume } from '@/types/resume';
import { apiBase } from '@/utils/request';

interface Props {
  resume: Pick<Resume, 'id' | 'title' | 'content'>;
  page: number;
  onPageChange: (page: number) => void;
}

export function filePreviewUrl(resume: Props['resume'], page: number) {
  const base = `${apiBase}/upload/resume/${encodeURIComponent(resume.id)}`;
  return resume.content.fileType === 'pdf' ? `${base}/preview?page=${page}` : `${base}/file`;
}

export default function UploadedFilePreview({ resume, page, onPageChange }: Props) {
  const count = resume.content.fileType === 'pdf' ? Math.max(1, resume.content.pageCount || 1) : 1;
  const src = filePreviewUrl(resume, page);
  return <div className="flex h-full flex-col gap-3 bg-canvas p-4">
    <PreviewImage key={src} src={src} alt={`${resume.title}第 ${page} 页`}/>
    {count > 1 && <div className="flex items-center justify-center gap-3 text-xs text-muted">
      <Button size="xs" variant="default" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>上一页</Button>
      <span>{page} / {count}</span>
      <Button size="xs" variant="default" disabled={page >= count} onClick={() => onPageChange(page + 1)}>下一页</Button>
    </div>}
  </div>;
}

function PreviewImage({ src, alt }: { src: string; alt: string }) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  return <div className="relative flex min-h-0 flex-1 items-center justify-center">
    {status === 'loading' && <Loader className="absolute" size="sm" color="var(--crud-color)" aria-label="正在加载简历预览"/>}
    {status === 'error'
      ? <p role="alert" className="max-w-sm rounded-xl bg-surface p-6 text-sm text-muted">原文件暂时无法预览，请稍后重试。若文件已失效，可重新导入。</p>
      : <img src={src} alt={alt} onLoad={() => setStatus('ready')} onError={() => setStatus('error')} className="h-full w-full object-contain"/>}
  </div>;
}
