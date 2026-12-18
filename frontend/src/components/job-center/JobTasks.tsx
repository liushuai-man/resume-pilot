import { useEffect, useState } from 'react';
import { ImagePlus, X } from 'lucide-react';
import CrudButton from '@/components/common/CrudButton';
import { notification } from '@/components/common/Notification';
import { getApiErrorMessage } from '@/utils/api-error';
import type { JobTask, TaskInput } from '@/types/job';
import { pending } from './useJobTasks';

export function validateImages(files: File[]) {
  if (files.length > 5 || files.some(file => !['image/png', 'image/jpeg', 'image/webp'].includes(file.type))) {
    return '请选择最多 5 张 PNG、JPEG 或 WebP 截图';
  }
  if (files.some(file => file.size > 4 * 1024 ** 2) || files.reduce((sum, f) => sum + f.size, 0) > 9 * 1024 ** 2) {
    return '每张截图不超过 4 MB，合计不超过 9 MB';
  }
}

function Preview({ file, remove }: { file: File; remove: () => void }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const src = URL.createObjectURL(file);
    setUrl(src);
    return () => URL.revokeObjectURL(src);
  }, [file]);
  return (
    <button type="button" className="relative" aria-label={`移除 ${file.name}`} onClick={remove}>
      <img className="h-20 w-16 rounded-md object-cover object-top" src={url || undefined} alt={file.name} />
      <X size={16} className="absolute right-0 top-0 rounded-full bg-surface text-ink" />
    </button>
  );
}

export function ScreenshotInput({ files, setFiles, recognize }: {
  files: File[];
  setFiles: (files: File[]) => void;
  recognize: () => void;
}) {
  const append = (incoming: FileList) => {
    const next = [...files, ...Array.from(incoming)];
    const error = validateImages(next);
    if (error) return notification.error(error);
    setFiles(next);
  };
  return (
    <div className="mt-4 space-y-3">
      <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border border-dashed border-brand bg-brand-soft p-5 text-sm text-brand focus-within:ring"
        onDragOver={event => event.preventDefault()}
        onDrop={event => { event.preventDefault(); append(event.dataTransfer.files); }}>
        <ImagePlus size={22} />
        上传、拖入或粘贴岗位截图
        <span className="text-xs text-muted">最多 5 张，按顺序识别 · 每张 4 MB，合计 9 MB</span>
        <input className="sr-only" type="file" multiple accept="image/png,image/jpeg,image/webp"
          onChange={event => { if (event.target.files) append(event.target.files); event.target.value = ''; }} />
      </label>
      {files.length > 0 && <>
        <div className="flex flex-wrap gap-2">{files.map((file, index) =>
          <Preview key={index} file={file} remove={() => setFiles(files.filter((_, i) => i !== index))} />)}</div>
        <p className="text-xs text-muted">请遮挡联系方式等隐私信息。截图上传到服务器识别，处理结束后清除原图。识别草稿最多保留一天。</p>
        <CrudButton onClick={recognize}>识别 {files.length} 张截图</CrudButton>
      </>}
    </div>
  );
}

const names = { profile: '生成画像', match: '简历匹配', ocr: '识别截图' };

export function TaskNotice({ task, open, dismiss, submit }: {
  task: JobTask;
  open: (task: JobTask) => void;
  dismiss: (id: string) => Promise<void>;
  submit: (input: TaskInput) => Promise<string>;
}) {
  const [busy, setBusy] = useState(false);
  const retry = async () => {
    if (!task.job_id) return;
    setBusy(true);
    try {
      if (task.kind === 'profile') await submit({ kind: 'profile', jobId: task.job_id });
      else if (task.profile_id && task.resume_id) {
        await submit({ kind: 'match', jobId: task.job_id, profileId: task.profile_id, resumeId: task.resume_id });
      }
      await dismiss(task.id);
    } catch (cause) {
      notification.error(getApiErrorMessage(cause, '重试失败，请检查材料'));
    } finally { setBusy(false); }
  };
  return (
    <div className="mb-3 flex flex-wrap items-center gap-3 rounded-lg bg-canvas px-4 py-3 text-sm">
      <span>{names[task.kind]} · {{ queued: '排队中', running: '处理中，可离开此页', completed: '草稿已就绪', failed: '失败' }[task.status]}</span>
      {task.kind === 'ocr' && !pending(task) && <button className="text-brand" onClick={() => open(task)}>{task.draft ? '核对草稿' : '重新上传'}</button>}
      {task.kind !== 'ocr' && task.status === 'failed' && <button disabled={busy} className="text-brand" onClick={retry}>重试</button>}
      {!pending(task) && <button className="ml-auto text-muted" onClick={() => dismiss(task.id)}>移除</button>}
    </div>
  );
}
