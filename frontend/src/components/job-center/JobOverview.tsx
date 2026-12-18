import { BriefcaseBusiness, ChevronRight, Plus } from 'lucide-react';
import CrudButton from '@/components/common/CrudButton';
import { pending } from './useJobTasks';
import type { JobDescription, JobTask } from '@/types/job';

export interface JobFilter {
  query: string;
  status: string;
}

interface Props {
  tasks: JobTask[];
  choices: Record<string, string>;
  jobs: JobDescription[];
  filter: JobFilter;
  onFilter: (filter: JobFilter) => void;
  onSelect: (job: JobDescription) => void;
  onCreate: () => void;
}

export default function JobOverview({ tasks, choices, jobs, filter, onFilter, onSelect, onCreate }: Props) {
  const reportFor = (job: JobDescription) => choices[job.id]
    ? job.matches?.find(item => item.resumeId === choices[job.id]) : job.matches?.[0];
  const statusOf = (job: JobDescription) => {
    const active = tasks.find(task => task.job_id === job.id && pending(task));
    if (active) return active.kind === 'profile' ? '生成中' : '匹配中';
    if (tasks.some(task => task.job_id === job.id && task.status === 'failed')) return '任务失败';
    if (!job.latestProfile) return '待分析';
    if (job.latestProfile.status !== 'confirmed') return '待确认';
    const report = reportFor(job);
    return !report ? '待匹配' : report.stale ? '需更新' : '已匹配';
  };
  const query = filter.query.trim().toLowerCase();
  const matches = jobs.filter(({ title, company, latestProfile }) =>
    [title, company, latestProfile?.jobTitle].some(value => value?.toLowerCase().includes(query)) || !query);
  const visible = matches.filter(job => !filter.status || statusOf(job) === filter.status);

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">岗位信息</h1>
        <CrudButton onClick={onCreate}><Plus size={16} />新增岗位</CrudButton>
      </header>
      <input type="search" aria-label="搜索岗位或公司" placeholder="搜索岗位或公司"
        className="w-full rounded-lg border border-border bg-surface px-3 py-2 sm:max-w-xs"
        value={filter.query} onChange={event => onFilter({ ...filter, query: event.target.value })} />
      <div className="flex flex-wrap gap-x-4 border-b border-border text-sm sm:gap-x-7">
        {['', '待分析', '待确认', '待匹配', '已匹配', '需更新'].map(status => (
          <button key={status} aria-pressed={filter.status === status} onClick={() => onFilter({ ...filter, status })}
            className={`border-b-2 pb-3 ${filter.status === status ? 'border-brand font-semibold text-brand' : 'border-transparent text-muted'}`}>
            {status || '全部'} <span className="text-xs">{matches.filter(job => !status || statusOf(job) === status).length}</span>
          </button>
        ))}
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {visible.map(job => {
          const report = reportFor(job);
          const profile = job.latestProfile;
          const title = job.title || profile?.jobTitle || '未命名岗位';
          return (
            <button key={job.id} onClick={() => onSelect(job)}
              className="flex min-w-0 flex-col rounded-xl border border-border bg-surface p-5 text-left hover:border-brand">
              <span className="flex w-full items-center gap-3">
                <span className="rounded-xl bg-brand-soft p-3 text-brand"><BriefcaseBusiness size={20} /></span>
                <span className="min-w-0">
                  <strong className="block truncate" title={title}>{title}</strong>
                  <span className="block truncate text-sm text-muted">{job.company || '未填写公司'}</span>
                </span>
              </span>
              <span className="my-5 line-clamp-2 min-h-10 break-all text-sm leading-5 text-muted">
                {profile?.keywords?.slice(0, 4).join(' · ') || job.rawText}
              </span>
              <span className="mt-auto flex w-full items-center justify-between border-t border-border pt-4 text-sm">
                <span className="min-w-0">
                  {report && <strong className="mr-2 text-base text-brand">{report.score} 分</strong>}
                  {statusOf(job)}
                  {report && <span className="block truncate text-xs text-muted">{report.resumeTitle}{report.stale ? ' · 旧报告' : ''}</span>}
                </span>
                <span className="flex items-center gap-1 text-brand">查看岗位 <ChevronRight size={15} /></span>
              </span>
            </button>
          );
        })}
      </div>
      {!visible.length && <p className="py-16 text-center text-muted">{jobs.length ? '没有符合条件的岗位，试试更换搜索词或筛选条件。' : '还没有目标岗位，点击「新增岗位」粘贴 JD。'}</p>}
    </div>
  );
}
