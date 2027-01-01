import { useState } from 'react';
import type { ProfileOverview } from '@/api/profile.api';

export default function InterviewTrend({ data, onOpen }: { data: ProfileOverview; onOpen: (id: string) => void }) {
  const [selected, setSelected] = useState('');
  const groups = new Map<string, ProfileOverview['interview']['trend']>();
  for (const item of data.interview.trend) {
    if (!item.comparisonKey) continue;
    const rows = groups.get(item.comparisonKey) ?? [];
    rows.push(item);
    groups.set(item.comparisonKey, rows);
  }
  const options = [...groups.entries()].sort((a, b) =>
    Date.parse(b[1].slice(-1)[0].date) - Date.parse(a[1].slice(-1)[0].date));
  const key = groups.has(selected) ? selected : (options.find(([, rows]) => rows.length >= 2) ?? options[0])?.[0];
  const items = (groups.get(key) ?? []).slice(-8);
  const date = (value: string) => new Date(value).toLocaleDateString();
  return <section className="min-w-0 rounded-xl border border-border bg-surface p-6">
    <h2 className="text-lg font-semibold">面试趋势</h2>
    <p className="mt-1 text-sm text-muted">仅比较同一岗位、岗位画像和评价版本的实战。陪练和缺少版本信息的记录不参与。</p>
    {options.length > 0 && <select aria-label="选择趋势分组" value={key} onChange={e => setSelected(e.target.value)}
      className="mt-3 w-full truncate rounded-lg border border-border bg-surface p-2 text-sm">
      {options.map(([id, rows], index) => <option key={id} value={id}>
        {rows[0].position} · 第 {index + 1} 组 · {rows.length} 场 · 最近 {date(rows.slice(-1)[0].date)}
      </option>)}
    </select>}
    {items.length >= 2 ? <>
      <div className="mt-8 flex h-44 items-end gap-2 border-b border-border px-2">
        {items.map(item => <button type="button" key={item.id} onClick={() => onOpen(item.id)}
          className="group flex h-full min-w-0 flex-1 items-end justify-center"
          aria-label={`查看 ${date(item.date)} 的面试报告，${item.score} 分`} title={date(item.date)}>
          <span className="relative w-full max-w-10 rounded-t-md bg-brand-soft transition group-hover:bg-brand"
            style={{ height: `${Math.max(item.score, 8)}%` }}>
            <span className="absolute -top-6 left-1/2 -translate-x-1/2 text-xs font-semibold">{item.score}</span>
          </span>
        </button>)}
      </div>
      <p className="mt-3 text-xs text-muted">最近 {items.length} 场 · {date(items[0].date)} 至 {date(items.slice(-1)[0].date)} · 点击查看原始报告</p>
    </> : <p className="mt-6 rounded-lg bg-surface-muted p-5 text-sm text-muted">可比证据不足，至少两场同岗、同口径实战后展示趋势。</p>}
  </section>;
}
