import { BriefcaseBusiness, ChevronRight, Plus } from 'lucide-react';
import CrudButton from '@/components/common/CrudButton';
import { pending } from './useJobTasks';
import type { JobDescription, JobTask } from '@/types/job';

export interface JobFilter {
  query: string;
  status: string;
  order?: 'recent' | 'score';
}

interface Props {
  tasks: JobTask[];
  choices: Record<string, string>;
  jobs: JobDescription[];
  filter: JobFilter;
  onFilter: (filter: JobFilter) => void;
  onSelect: (job: JobDescription, report?: boolean) => void;
  onCreate: () => void;
}

export default function JobOverview({ tasks, choices, jobs, filter, onFilter, onSelect, onCreate }: Props) {
  const reportFor = (job: JobDescription) => choices[job.id]
    ? job.matches?.find(item => item.resumeId === choices[job.id]) : job.matches?.[0];
  const taskStates = new Map<string, string>();
  for (const task of tasks) {
    if (!task.job_id) continue;
    if (pending(task)) taskStates.set(task.job_id, task.kind === 'profile' ? '生成中' : '匹配中');
    else if (task.status === 'failed' && !taskStates.has(task.job_id)) taskStates.set(task.job_id, '任务失败');
  }
  const statusOf = (job: JobDescription) => {
    const state = taskStates.get(job.id);
    if (state) return state;
    if (!job.latestProfile) return '待分析';
    if (job.latestProfile.status !== 'confirmed') return '待确认';
    const report = reportFor(job);
    return !report ? '待匹配' : report.stale ? '需更新' : '已匹配';
  };
  const query = filter.query.trim().toLowerCase();
  const matches = jobs.filter(({ title, company, latestProfile }) =>
    [title, company, latestProfile?.jobTitle].some(value => value?.toLowerCase().includes(query)) || !query);
  const visible = matches.filter(job => !filter.status || statusOf(job) === filter.status);

  if (filter.order === 'score') {
    visible.sort((left, right) => (reportFor(right)?.score ?? -1) - (reportFor(left)?.score ?? -1));
  }
  const statuses = ['', '待分析', '待确认', '待匹配', '已匹配', '需更新', '生成中', '匹配中', '任务失败']
    .filter(status => !status || status === filter.status || matches.some(job => statusOf(job) === status));

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">岗位信息</h1>
        <CrudButton onClick={onCreate}><Plus size={16} />新增岗位</CrudButton>
      </header>
      <div className="flex flex-wrap items-center gap-3">
        <input type="search" aria-label="搜索岗位或公司" placeholder="搜索岗位或公司"
        className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm sm:max-w-xs"
        value={filter.query} onChange={event => onFilter({ ...filter, query: event.target.value })} />
        <select aria-label="筛选岗位状态" className="flex-1 rounded-lg border border-border bg-surface px-2 py-2 text-sm sm:hidden"
          value={filter.status} onChange={event => onFilter({ ...filter, status: event.target.value })}>
          {statuses.map(status => <option key={status} value={status}>{status || '全部岗位'} ({matches.filter(job => !status || statusOf(job) === status).length})</option>)}
        </select>
        <select aria-label="岗位排序" className="rounded-lg border border-border bg-surface px-2 py-2 text-sm"
          value={filter.order || 'recent'} onChange={event => onFilter({ ...filter, order: event.target.value === 'score' ? 'score' : 'recent' })}>
          <option value="recent">最近更新</option><option value="score">匹配分从高到低</option>
        </select>
        <small className="ml-auto hidden text-muted lg:block">Ctrl + V 粘贴岗位信息</small>
      </div>
      <div className="hidden gap-6 overflow-x-auto border-b border-border text-sm sm:flex">
        {statuses.map(status => (
          <button key={status} aria-pressed={filter.status === status} onClick={() => onFilter({ ...filter, status })}
            className={`shrink-0 border-b-2 pb-3 ${filter.status === status ? 'border-brand font-semibold text-brand' : 'border-transparent text-muted'}`}>
            {status || '全部'} <span className="text-xs">{matches.filter(job => !status || statusOf(job) === status).length}</span>
          </button>
        ))}
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {visible.map(job => {
          const report = reportFor(job);
          const profile = job.latestProfile;
          const status = statusOf(job);
          const showReport = Boolean(report && (status === '已匹配' || status === '需更新'));
          const title = job.title || profile?.jobTitle || '未命名岗位';
          return (
            <button key={job.id} onClick={() => onSelect(job, showReport)}
              className="flex min-w-0 flex-col rounded-xl border border-border bg-surface p-5 text-left transition-colors hover:border-brand focus-visible:outline-brand">
              <span className="flex w-full items-center gap-3">
                <span className="rounded-xl bg-brand-soft p-3 text-brand"><BriefcaseBusiness size={20} /></span>
                <span className="min-w-0">
                  <strong className="block truncate" title={title}>{title}</strong>
                  <span className="block truncate text-sm text-muted">{job.company || '未填写公司'}</span>
                </span>
              </span>
              <span className="my-4 flex min-h-16 w-full flex-col justify-center gap-2 text-sm text-muted">
                {(profile?.seniority || profile?.industry) && <span className="truncate">{[profile.industry, profile.seniority].filter(Boolean).join(' · ')}</span>}
                {profile?.keywords?.length ? (
                  <span className="flex gap-1.5 overflow-hidden">
                    {profile.keywords.slice(0, 3).map(word => <span key={word} className="truncate rounded-md bg-canvas px-2 py-1 text-xs">{word}</span>)}
                  </span>
                ) : <span className="line-clamp-2 break-all">{job.rawText}</span>}
              </span>
              <span className="mt-auto flex w-full items-center justify-between border-t border-border pt-4 text-sm">
                <span className="min-w-0">
                  {report && <strong className="mr-2 text-xl tabular-nums text-brand">{report.score} 分</strong>}
                  <span className={status === '需更新' || status === '任务失败' ? 'text-warning' : 'text-muted'}>{status}</span>
                  {report && <span className="block truncate text-xs text-muted">{report.resumeTitle}{report.stale ? ' · 旧报告' : ''}</span>}
                </span>
                <span className="flex shrink-0 items-center gap-1 font-medium text-brand">{showReport ? '查看报告' : '查看岗位'} <ChevronRight size={15} /></span>
              </span>
            </button>
          );
        })}
      </div>
      {!visible.length && <p className="py-16 text-center text-muted">{jobs.length ? '没有符合条件的岗位，试试更换搜索词或筛选条件。' : '还没有目标岗位，点击「新增岗位」粘贴 JD。'}</p>}
    </div>
  );
}
