import { useEffect, useRef, useState } from 'react';
import { MessagesSquare, Pause, Send, UserRound } from 'lucide-react';
import { runs, type Run } from '@/api/interview-run.api';
import CrudButton from '@/components/common/CrudButton';

export interface RoomProps {
  session: Run;
  busy: boolean;
  error: string;
  draft: string;
  setDraft: (text: string) => void;
  back: () => void;
  perform: (task: () => Promise<Run>) => void;
}

export default function SimulationRoom({ session: s, busy, error, draft, setDraft, back, perform }: RoomProps) {
  const [chat, setChat] = useState(false);
  const [elapsed, setElapsed] = useState(s.elapsedMs);
  const pending = useRef<{ id: string; text: string; skip: boolean; question: string }>();
  const bottom = useRef<HTMLDivElement>(null);
  const question = s.currentQuestion;
  const waiting = s.phase === 'awaiting_answer';
  const paused = s.phase === 'paused';
  const interviewer = s.interviewer?.name ?? '面试官';
  useEffect(() => {
    setElapsed(s.elapsedMs);
    if (!waiting && s.phase !== 'awaiting_next') return;
    const start = Date.now();
    const timer = window.setInterval(() => setElapsed(s.elapsedMs + Date.now() - start), 1000);
    return () => window.clearInterval(timer);
  }, [s, waiting]);
  useEffect(() => { if (chat) bottom.current?.scrollIntoView({ block: 'nearest' }); }, [chat, question?.id]);

  function submit(skip: boolean) {
    if (!question || busy || (!skip && !draft.trim())) return;
    if (skip && draft.trim() && !window.confirm('跳过本题并放弃未提交的草稿？')) return;
    const last = pending.current;
    const id = last && last.text === draft && last.skip === skip && last.question === question.id ? last.id : crypto.randomUUID();
    pending.current = { id, text: draft, skip, question: question.id };
    perform(async () => {
      await runs.answer(s, id, draft, skip);
      pending.current = undefined;
      setDraft('');
      return runs.next(s.sessionId, id);
    });
  }
  function finish() {
    if (window.confirm('确认结束本场面试？仅已提交的有效回答参与评分。')) perform(() => runs.finish(s));
  }
  const seconds = Math.floor(elapsed / 1000);
  return <section className="mx-auto flex min-h-full max-w-4xl flex-col gap-5 p-4 md:p-8">
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
      <div className="min-w-0"><h1 className="truncate text-lg font-semibold">{s.targetPosition}</h1>
        <p className="truncate text-xs text-muted">{s.resumeTitle} · <span className="tabular-nums">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</span></p></div>
      <div className="flex flex-wrap items-center gap-2">
        <button className="tool-button" onClick={() => setChat(!chat)}>{chat ? <UserRound size={15}/> : <MessagesSquare size={15}/>}{chat ? '专注答题' : '对话式'}</button>
        {waiting && <button className="tool-button" disabled={busy} onClick={() => perform(() => runs.control(s, 'pause'))}><Pause size={14}/>暂停</button>}
        {(waiting || paused || s.phase === 'awaiting_next') && <button className="tool-button text-danger" disabled={busy} onClick={finish}>结束面试</button>}
      </div>
    </header>
    <div className="flex flex-1 flex-col justify-center">
      {chat && <div className="max-h-[42vh] space-y-4 overflow-y-auto pb-3">
        {s.answers.map(a => <div key={a.questionId} className="space-y-2 text-sm">
          <p className="max-w-[85%] whitespace-pre-wrap break-words rounded-xl bg-surface-muted p-4">{s.questions.find(q => q.id === a.questionId)?.content}</p>
          <p className="ml-auto w-fit max-w-[85%] whitespace-pre-wrap break-words rounded-xl bg-brand-soft p-4">{a.content || '已跳过'}</p>
        </div>)}
        <div ref={bottom}/>
      </div>}
      <div className={chat ? 'py-3' : 'mx-auto max-w-2xl py-10 text-center'}>
        {!chat && <div className="mx-auto mb-6 grid h-24 w-24 place-items-center rounded-full bg-brand-soft text-4xl font-semibold text-brand ring-1 ring-border ring-offset-8 ring-offset-surface">{Array.from(interviewer)[0]}</div>}
        <p className="break-words text-sm font-medium">{interviewer} <span className="text-muted"> · {s.interviewer?.traits ?? '实战模拟'}</span></p>
        <p className="mt-2 text-xs text-brand">第 {s.progress.mainIndex} 题 · {s.progress.mainMin === s.progress.mainLimit ? '共 ' + s.progress.mainLimit + ' 题' : '自适应 ' + s.progress.mainMin + '–' + s.progress.mainLimit + ' 题'}{question?.followUpFrom && ' · 追问'}</p>
        <h2 aria-live="polite" className="mt-4 whitespace-pre-wrap break-words text-xl font-semibold leading-relaxed">
          {busy ? '正在处理本场面试…' : paused ? '面试已暂停' : question?.content ?? (s.phase === 'awaiting_next' ? '回答已保存' : s.phase === 'failed' ? '报告生成失败，回答已保存' : s.phase === 'generating' ? '报告生成中' : '本场问答已完成')}
        </h2>
      </div>
    </div>
    {error && <div role="alert" className="text-center text-sm text-danger">{error} <button className="tool-button" disabled={busy} onClick={() => perform(() => runs.read(s.sessionId))}>刷新进度</button></div>}
    {waiting ? <div className="mb-4 rounded-2xl border border-border-strong bg-surface p-4 focus-within:border-brand">
      <textarea aria-label="文字回答" className="w-full resize-y bg-transparent text-sm leading-6 outline-none" rows={4} maxLength={20000}
        placeholder="写下你的回答…" disabled={busy} value={draft} onChange={e => setDraft(e.target.value)}/>
      <div className="flex items-center justify-between">
        <button className="text-sm text-muted" disabled={busy} onClick={() => submit(true)}>跳过本题</button>
        <CrudButton disabled={busy || !draft.trim()} onClick={() => submit(false)}>提交回答<Send size={14}/></CrudButton>
      </div>
    </div> : <div className="mb-8 flex justify-center gap-3">
      <button className="tool-button" disabled={busy} onClick={back}>返回面试首页</button>
      <CrudButton disabled={busy} onClick={() => perform(() => paused ? runs.control(s, 'resume')
        : s.pendingSubmissionId ? runs.next(s.sessionId, s.pendingSubmissionId) : runs.finish(s))}>
        {paused ? '继续面试' : s.pendingSubmissionId ? '重新生成下一题' : s.phase === 'generating' ? '检查报告进度' : '生成报告'}
      </CrudButton>
    </div>}
  </section>;
}
