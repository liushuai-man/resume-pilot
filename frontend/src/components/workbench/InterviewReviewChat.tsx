import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { aiApi, type ReviewScope, type ReviewSession } from '@/api/ai.api';
import WorkbenchChat from './WorkbenchChat';

export default function InterviewReviewChat({ scope }: { scope: ReviewScope }) {
  const [, setParams] = useSearchParams();
  const [session, setSession] = useState<ReviewSession>();
  const [failed, setFailed] = useState(false);
  const { resultId, questionId, mode } = scope;
  useEffect(() => {
    let active = true;
    aiApi.openReview({ resultId, questionId, mode }).then(({ data }) => {
      if (active) setSession(data);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [resultId, questionId, mode]);
  if (failed) return <div className="p-6 text-sm" role="alert">无法读取复盘，请核对账号和报告状态。
    <Link className="underline" to="/interviews/history">返回面试记录</Link></div>;
  if (!session) return <p className="p-6">正在读取本题…</p>;
  const { context, options } = session;
  return <main className="flex h-full min-h-0 flex-col bg-surface text-ink">
    <header className="max-h-[42%] shrink-0 overflow-auto border-b border-border px-5 py-3 text-sm">
      <div className="mx-auto max-w-3xl space-y-2 break-words">
        <div className="flex items-center justify-between gap-3">
          <h1 className="font-semibold">Chat · 面试复盘</h1>
          <Link className="underline" to={`/interviews/results/${resultId}#answer-${questionId}`}>返回报告原题</Link>
        </div>
        <select aria-label="切换复盘题目" className="w-full truncate rounded-lg border border-border bg-surface p-2"
          value={questionId} onChange={e => setParams({ resultId, questionId: e.target.value, mode })}>
          {options.map((q, i) => <option key={q.id} value={q.id}>{i + 1}. {q.followUpFrom && '追问 · '}{q.content}</option>)}
        </select>
        {context.parent && <p className="text-muted">主问题 · {context.parent}</p>}
        <p className="font-medium">{context.question}</p>
        <details><summary className="cursor-pointer text-muted">查看原回答和评价</summary>
          <p className="my-2 whitespace-pre-wrap">{context.answer}</p>
          <p>原评价 {context.evaluation.score}/10 · {context.evaluation.feedback}</p>
        </details>
        <div className="flex gap-2">{(['discuss', 'retry'] as const).map(value =>
          <button key={value} aria-pressed={mode === value} className="rounded-lg border border-border px-3 py-1 aria-pressed:bg-ink aria-pressed:text-surface"
            onClick={() => setParams({ resultId, questionId, mode: value })}>{value === 'retry' ? '重新作答' : '单题讨论'}</button>)}</div>
      </div>
    </header>
    <div className="min-h-0 flex-1">
      <WorkbenchChat resume={null} conversationId={session.id} review={scope} onUnavailable={() => setFailed(true)}
        onTask={() => {}} onOpenTool={() => {}}/>
    </div>
  </main>;
}
