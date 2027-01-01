import type { InterviewReportData } from '@/api/interview.api';

export default function SimulationReviewSummary({ report, train }: {
  report: InterviewReportData;
  train?: (goal: string) => void;
}) {
  const review = report.review;
  if (!review) return null;
  const link = (id: string) => {
    const index = report.answers?.findIndex(a => a.questionId === id) ?? -1;
    return index < 0 ? null : <a className="text-muted underline underline-offset-4" href={`#answer-${id}`}>查看第 {index + 1} 次回答</a>;
  };
  return <div className="mb-4 space-y-4 break-words text-sm leading-6 text-ink">
    {review.impressions.length > 0 && <section className="space-y-3 rounded-xl border border-border bg-surface p-5">
      <h2 className="text-base font-semibold">面试官印象</h2>
      {review.impressions.map(item => <div key={item.questionId}>
        <p>{item.text}</p>
        <blockquote className="my-2 border-l-2 border-border pl-3 text-muted">“{item.quote}”</blockquote>
        {link(item.questionId)}
      </div>)}
    </section>}
    {review.plan.length > 0 && <section className="space-y-3 rounded-xl border border-border bg-surface p-5">
      <h2 className="text-base font-semibold">提升计划</h2>
      {review.plan.map((item, i) => <div key={item.questionId} className="space-y-1">
        <h3 className="font-medium">{i + 1}. {item.goal}</h3>
        <p className="text-muted">{item.exercise}</p>
        <div className="flex flex-wrap items-center justify-between gap-2">
          {link(item.questionId)}
          {train && <button className="tool-button" onClick={() => train(item.goal)}>练习这个目标</button>}
        </div>
      </div>)}
    </section>}
  </div>;
}
