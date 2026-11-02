import { Check, Plus } from 'lucide-react';
import type { JobDescription } from '@/types/job';

interface JobSidebarProps {
  jobs: JobDescription[];
  selectedId: string | null;
  onSelect: (job: JobDescription) => void;
  onCreate: () => void;
  disabled?: boolean;
}

export default function JobSidebar({ jobs, selectedId, onSelect, onCreate, disabled }: JobSidebarProps) {
  return (
    <aside className="w-72 shrink-0 overflow-y-auto rounded-xl border border-border bg-surface p-4">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div><h2 className="text-base font-semibold">目标岗位</h2><p className="text-xs text-muted">{jobs.length} 个 JD</p></div>
        <button type="button" onClick={onCreate} disabled={disabled} aria-label="添加 JD" title="添加 JD" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand text-brand-contrast transition hover:bg-brand-hover disabled:opacity-50"><Plus size={17}/></button>
      </div>
      <div className="space-y-2">
        {jobs.map((job) => (
          <button
            key={job.id}
            onClick={() => onSelect(job)}
            className={`w-full rounded-lg border p-3 text-left ${
              selectedId === job.id
                ? 'border-border-strong bg-surface-muted'
                : 'border-border hover:bg-surface-muted'
            }`}
          >
            <p className="truncate font-medium text-ink">
              {job.latestProfile?.jobTitle || job.title || '未命名岗位'}
            </p>
            <p className="mt-1 truncate text-xs text-muted">
              {job.company || '未填写公司'} · {job.latestProfile
                ? `V${job.latestProfile.version}`
                : '待分析'}
            </p>
            {job.latestProfile?.status === 'confirmed' && (
              <span className="mt-2 inline-flex items-center gap-1 text-xs text-green-600">
                <Check size={12} />已确认
              </span>
            )}
          </button>
        ))}
        {jobs.length === 0 && (
          <p className="py-10 text-center text-sm text-gray-400">还没有目标岗位</p>
        )}
      </div>
    </aside>
  );
}
