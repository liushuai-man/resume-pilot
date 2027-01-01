import { useEffect, useRef, useState } from 'react';
import { Lightbulb, RotateCcw, ArrowRight } from 'lucide-react';
import { runs, type Attempt, type PracticeAction } from '@/api/interview-run.api';
import InterviewerAvatar from './InterviewerAvatar';
import CrudButton from '@/components/common/CrudButton';
import type { RoomProps } from './SimulationRoom';

function Attempts({ items }: { items: Attempt[] }) {
  return <ol className="ml-2 space-y-5 border-l border-border pl-5">
    {items.map((a, i) => <li key={a.attemptId} className="relative space-y-2">
      <span className="absolute -left-[26px] top-1 h-3 w-3 rounded-full border-2 border-brand bg-surface"/>
      <p className="text-xs font-medium text-muted">第 {i + 1} 次作答 · {a.retry ? '重答' : '初答'} · {a.hint ? '使用提示' : a.retry ? '参考反馈' : '独立作答'}{a.coach && ' · ' + a.coach.name}</p>
      <p className="whitespace-pre-wrap break-words text-sm leading-6">{a.answer}</p>
      <div className="rounded-xl bg-brand-soft p-4 text-sm leading-6">
        <h3 className="mb-1 font-semibold text-brand">陪练反馈</h3>
        <p className="whitespace-pre-wrap break-words">{a.feedback}</p>
      </div>
    </li>)}
  </ol>;
}

export function PracticeReview({ id, back, train }: { id: string; back: () => void; train?: (goal: string) => void }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof runs.summary>>>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    runs.summary(id).then(row => { if (active) setData(row); }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [id]);
  return <main className="mx-auto max-w-3xl space-y-6 p-5 text-ink md:p-8">
    <button className="tool-button" onClick={back}>返回面试首页</button>
    <h1 className="text-xl font-semibold">训练小结</h1>
    {data ? <>
      <div className="rounded-xl border border-border p-5">
        <p className="break-words font-medium">{data.goal}</p>
        <p className="mt-2 text-sm text-muted">{data.summary}</p>
      </div>
      {[...new Set(data.attempts.map(a => a.questionId))].map((key, i) => {
        const attempts = data.attempts.filter(a => a.questionId === key);
        return <section className="space-y-4" key={key}>
          <h2 className="break-words font-semibold">{i + 1}. {attempts[0].stage && attempts[0].stage + ' · '}{attempts[0].question}</h2>
          <Attempts items={attempts}/>
          {train && <button className="tool-button" onClick={() => train((data.goal + (attempts[0].stage ? ` · ${attempts[0].stage}` : '')).slice(0, 200))}>继续专项训练</button>}
        </section>;
      })}
    </> : <p role="status">{failed ? '暂时无法读取小结，请返回首页重试。' : '正在读取训练小结…'}</p>}
  </main>;
}

export default function PracticeRoom({ session: s, busy, perform, draft, setDraft, error, back }: RoomProps) {
  const p = s.practice!;
  const q = s.currentQuestion!;
  const attempts = p.attempts.filter(a => a.questionId === q.id);
  const pending = useRef<{ question: string; answer: string; id: string }>();
  const actions = useRef<HTMLDivElement>(null);
  useEffect(() => {
    actions.current?.scrollIntoView({ block: 'nearest' });
  }, [s.phase, q.id]);
  const act = (action: PracticeAction) => {
    if (action === 'replace' && draft.trim() && !window.confirm('换题会清空当前草稿，继续吗？')) return;
    perform(() => runs.practice(s, action));
  };
  function submit() {
    if (!draft.trim() || busy) return;
    if (pending.current?.question !== q.id || pending.current.answer !== draft) {
      pending.current = { question: q.id, answer: draft, id: crypto.randomUUID() };
    }
    const { id } = pending.current;
    perform(async () => {
      await runs.answer(s, id, draft, false);
      pending.current = undefined;
      setDraft('');
      return runs.next(s.sessionId, id);
    });
  }
  function finish() {
    if (window.confirm(p.attempts.length ? '结束练习并汇总已提交的回答？未提交的草稿将丢失。' : '尚未作答，结束后不会生成小结。确定结束吗？')) {
      perform(() => runs.finish(s));
    }
  }
  return <main className="mx-auto max-w-3xl space-y-6 p-4 text-ink md:p-8">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
      <p className="font-semibold text-brand">AI 陪练 · {s.progress.mainIndex} / {s.progress.mainLimit}</p>
      <div className="flex flex-wrap gap-2">
        <button className="tool-button" disabled={busy} onClick={back}>返回面试首页</button>
        {s.phase !== 'awaiting_feedback' && <button className="tool-button" disabled={busy} onClick={finish}>结束练习</button>}
      </div>
    </div>
    {p.stages && <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-muted"><InterviewerAvatar name={s.interviewer?.name ?? '默认教练'} compact/>{s.interviewer?.name ?? '默认教练'}</span>
      {p.stages.map((stage, i) => <span key={stage} aria-current={i + 1 === s.progress.mainIndex ? 'step' : undefined}
        className={i + 1 === s.progress.mainIndex ? 'font-semibold text-brand' : 'text-muted'}>{i + 1}. {stage}</span>)}
    </div>}
    <h1 className="break-words text-xl font-semibold leading-relaxed">{q.content}</h1>
    {p.hint && <p className="flex gap-2 rounded-xl bg-surface-muted p-4 text-sm leading-6"><Lightbulb className="shrink-0 text-brand" size={19}/>{p.hint}</p>}
    {!!attempts.length && <Attempts items={attempts}/>}
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    <div ref={actions} aria-live="polite" className="pb-6">
      {busy ? <p role="status" className="text-sm text-muted">正在处理本次练习…</p>
        : s.phase === 'awaiting_feedback' ? <div className="space-y-3">
          <p>回答已保存，可继续获取反馈。</p>
          <CrudButton onClick={() => perform(() => runs.next(s.sessionId, s.pendingSubmissionId!))}>继续获取反馈</CrudButton>
        </div> : s.phase === 'reviewing' ? <div className="flex flex-wrap justify-end gap-3">
          {p.attempts.length < 30 && <button className="tool-button" onClick={() => act('retry')}><RotateCcw size={15}/>再答一次</button>}
          {s.progress.mainIndex < s.progress.mainLimit && p.attempts.length < 30
            ? <CrudButton onClick={() => act('advance')}>下一题<ArrowRight size={15}/></CrudButton>
            : <CrudButton onClick={finish}>生成训练小结</CrudButton>}
        </div> : s.phase === 'paused' ? <CrudButton onClick={() => perform(() => runs.control(s, 'resume'))}>继续练习</CrudButton>
        : <div className="space-y-3 rounded-2xl border border-border-strong bg-surface p-4 focus-within:border-brand">
          <textarea rows={5} maxLength={20000} aria-label="陪练回答" placeholder={attempts.length ? '参考反馈，换一种说法试试…' : '写下你的回答…'}
            value={draft} onChange={e => setDraft(e.target.value)} className="w-full resize-y bg-transparent text-sm leading-6 outline-none"/>
          <div className="flex flex-wrap items-center gap-2">
            {!p.hint && <button className="tool-button" onClick={() => act('hint')}><Lightbulb size={15}/>提示</button>}
            {!attempts.length && p.replacementsLeft > 0 && <button className="tool-button" onClick={() => act('replace')}>换题</button>}
            <div className="ml-auto"><CrudButton disabled={!draft.trim()} onClick={submit}>获取反馈</CrudButton></div>
          </div>
        </div>}
    </div>
  </main>;
}
