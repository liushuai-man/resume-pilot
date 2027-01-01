import { sampleInterview } from '@/utils/guest-samples';
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button, Loader, Text, Title } from '@mantine/core';
import { CircleAlert, RefreshCw } from 'lucide-react';
import { notifications } from '@mantine/notifications';
import { interviewApi, type InterviewResult } from '@/api/interview.api';
import { retryReport } from '@/api/interview-run.api';
import InterviewPipelineStatus, { interviewNodeLabel } from '@/components/interview/InterviewPipelineStatus';
import InterviewReportOverview from '@/components/interview/InterviewReportOverview';
import SimulationReviewSummary from '@/components/interview/SimulationReviewSummary';
import InterviewReportSummary from '@/components/interview/InterviewReportSummary';
import { formatDateTime } from '@/utils/format';
import { useUserStore } from '@/store/useUserStore';
import { guestWorkspace } from '@/services/guest-workspace';

export default function InterviewResultPage() {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const [loading, setLoading] = useState(true);
  const [result, setResult] = useState<InterviewResult | null>(null);
  const [retrying, setRetrying] = useState(false);

  const isGuest = useUserStore((state) => state.isGuest || !state.user?.id);


  useEffect(() => {
    if (!id) return;
    let active = true;
    setLoading(true);
    setResult(null);
    const loadResult = isGuest
      ? guestWorkspace.listInterviewResults().then((items) => [sampleInterview, ...items].find((item) => item.id === id) || null)
      : interviewApi.getInterviewResult(id);
    loadResult.then(row => { if (active) setResult(row); })
      .catch(() => notifications.show({ title: '错误', message: '获取面试结果失败', color: 'red' }))
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [id, isGuest]);

  useEffect(() => {
    if (loading || !result || result.id !== id) return;
    const anchor = window.location.hash.slice(1);
    if (anchor.startsWith('answer-')) document.getElementById(anchor)?.scrollIntoView();
  }, [loading, result, id]);

  if (loading) return <div className="flex min-h-[50vh] items-center justify-center"><Loader size="xl" color="#176B52"/></div>;
  if (!result) return <div className="flex min-h-[50vh] flex-col items-center justify-center gap-4"><Text c="dimmed">未找到面试结果</Text><Button variant="outline" onClick={() => navigate('/interviews/history')}>查看面试记录</Button></div>;

  if (result.status === 'generating') return <div className="flex min-h-[50vh] flex-col items-center justify-center gap-4 text-center"><Loader size="lg" color="#176B52"/><Title order={3}>报告生成中</Title><Text c="dimmed">当前步骤：{interviewNodeLabel(result.current_node)}。完整问答已保存。</Text><InterviewPipelineStatus result={result}/><Button variant="outline" onClick={() => window.location.reload()}>刷新状态</Button></div>;

  if (result.status === 'failed') return <div className="flex min-h-[50vh] flex-col items-center justify-center gap-4 px-6 text-center"><CircleAlert size={40} className="text-red-500"/><Title order={3}>报告生成失败</Title><Text c="dimmed">“{interviewNodeLabel(result.failed_node)}”未完成，完整问题和回答已经保存。</Text><InterviewPipelineStatus result={result}/><Button leftSection={<RefreshCw size={16}/>} loading={retrying} onClick={async () => {
    setRetrying(true);
    try {
      if (isGuest) return navigate("/auth/login");
      const updated = await retryReport(result);
      setResult(updated);
      if (updated.status !== 'completed') notifications.show({ title: '仍未生成', message: '请稍后再次重试', color: 'red' });
    } catch { notifications.show({ title: '重试失败', message: '问答记录仍已安全保存', color: 'red' }); }
    finally { setRetrying(false); }
  }}>重新执行：{interviewNodeLabel(result.failed_node)}</Button></div>;

  if (!result.report) return <div className="flex min-h-[50vh] flex-col items-center justify-center gap-4"><CircleAlert size={36} className="text-amber-500"/><Title order={3}>报告数据不完整</Title><Text c="dimmed">没有找到可验证的正式评价数据，不展示推导分数。</Text><Button variant="outline" onClick={() => navigate('/interviews/history')}>返回面试记录</Button></div>;

  return <main className="mx-auto max-w-3xl px-5 py-8 text-ink">
    {isGuest && <p className="mb-4 text-brand">示例报告 · 非真实 AI 分析</p>}
    <InterviewReportOverview report={result.report} position={result.position} date={formatDateTime(result.created_at)}/>
    {result.report.interviewContext?.personalization && <div className="mb-4 flex flex-wrap gap-3 text-sm text-muted">
      <span>{result.report.interviewContext.personalization.focus
        ? '本场优先考察' + result.report.interviewContext.personalization.focus : '历史依据不足，沿用岗位大纲'}</span>
      {result.report.interviewContext.personalization.resultIds.map((source, i) =>
        <button className="underline" key={source} onClick={() => navigate('/interviews/results/' + source)}>历史报告 {i + 1}</button>)}
    </div>}
    <SimulationReviewSummary report={result.report} train={!isGuest
      ? trainingGoal => navigate('/interviews', { state: { trainingGoal } }) : undefined}/>
    <InterviewReportSummary report={result.report}/>
    {(result === sampleInterview || result.report.reportVersion === 'interview-report-v4-main-group') && <section className="mb-6 space-y-4 rounded-xl border border-border bg-surface p-5 text-ink">
      <h2 className="font-semibold">逐题复盘 · {result.report.interviewContext?.interviewer?.name ?? '实战模拟'}</h2>
      {result.report.answers?.map(answer => {
        const report = result.report!;
        const q = report.questions?.find(item => item.id === answer.questionId);
        const evaluation = report.questionEvaluations.find(item => item.questionId === answer.questionId);
        const detail = report.review?.items.find(item => item.questionId === answer.questionId);
        return <article id={`answer-${answer.questionId}`} className="scroll-mt-20 break-words space-y-2 border-t border-border pt-4 text-sm" key={answer.questionId}>
          <h3 className="break-words font-medium">{q?.followUpFrom && '追问 · '}{q?.content}</h3>
          {detail && <p className="text-muted">考察意图 · {detail.intent}</p>}
          <p className="whitespace-pre-wrap break-words rounded-lg bg-surface-muted p-3">{report.skipped?.includes(answer.questionId) || !answer.content ? '已跳过 · 未计分' : answer.content}</p>
          {evaluation && <p className="break-words text-muted">评价 {evaluation.score}/10 · {evaluation.feedback}</p>}
          {detail && <>
            {evaluation?.strengths?.length ? <p>亮点 · {evaluation.strengths.join('；')}</p> : null}
            {evaluation?.weaknesses?.length ? <p>待改进 · {evaluation.weaknesses.join('；')}</p> : null}
            <p>参考思路 · {detail.outline}</p>
            {detail.checks.map(check => <aside key={check.resumeQuote} className="rounded-lg border border-border p-3">
              <h4 className="font-medium">简历数据待核实</h4>
              <p>面试时的简历 “{check.resumeQuote}”</p>
              <p>本题回答 “{check.answerQuote}”</p>
              <p className="text-muted">请核对项目、时间范围和统计口径。简历未修改。</p>
            </aside>)}
          </>}
          {q && evaluation && !report.skipped?.includes(q.id) && <div className="flex flex-wrap gap-2">
            {(['discuss', 'retry'] as const).map(mode => <button key={mode} className="tool-button"
              onClick={() => isGuest ? navigate('/auth/login') : navigate('/workbench?' + new URLSearchParams({ resultId: result.id, questionId: q.id, mode }))}>
              {mode === 'retry' ? '重新作答' : '在 Chat 讨论'}
            </button>)}
          </div>}
          {q && <button className="tool-button" onClick={() => navigate('/interviews', {
            state: { trainingGoal: (q.topic || q.content).slice(0, 200) },
          })}>专项训练</button>}
        </article>;
      })}
    </section>}
    <div className="flex justify-center gap-3 border-t border-slate-200 pt-8"><Button variant="outline" onClick={() => navigate('/interviews')}>重新面试</Button><Button onClick={() => navigate('/resumes')}>返回我的简历</Button></div>
  </main>;
}
