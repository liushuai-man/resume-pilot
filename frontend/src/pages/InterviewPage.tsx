import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Button, Loader, Modal, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { CheckCircle2, PanelRightOpen } from 'lucide-react';
import InterviewChat from '@/components/interview/InterviewChat';
import SimulationWorkspace from '@/components/interview/SimulationWorkspace';
import { runs, type ActiveRun, type PracticeSummary } from '@/api/interview-run.api';
import InterviewNotesPanel from '@/components/interview/InterviewNotesPanel';
import InterviewReport from '@/components/interview/InterviewReport';
import InterviewResumePreview from '@/components/interview/InterviewResumePreview';
import InterviewToolbar from '@/components/interview/InterviewToolbar';
import InterviewTranscriptPanel from '@/components/interview/InterviewTranscriptPanel';
import JobProfilePanel from '@/components/interview/JobProfilePanel';
import InterviewToolTabs from '@/components/interview/InterviewToolTabs';
import InterviewHistoryPage from './InterviewHistoryPage';
import { useInterviewResources } from '@/hooks/useInterviewResources';
import { useInterviewSession } from '@/hooks/useInterviewSession';
import { useInterviewWorkspace } from '@/hooks/useInterviewWorkspace';
import { useUserStore } from '@/store/useUserStore';
import { guestSampleResume } from '@/utils/guest-samples';

const sectionNames: Record<string, string> = {
  basicInfo: '基本信息', experience: '工作经历', projects: '项目经历', skills: '技能',
  education: '教育经历', careerObjective: '职业目标', certifications: '证书', campusExperiences: '校园经历',
};
const getSectionName = (key: string) => sectionNames[key] || key;
const INTERVIEW_TOOL_MIN_WIDTH = 340;
const INTERVIEW_TOOL_MAX_WIDTH = 800;

interface InterviewPageProps { embedded?: boolean; workspaceResumeId?: string; onExit?: () => void; }

export default function InterviewPage(props: InterviewPageProps = {}) {
  const { user, isGuest } = useUserStore();
  return <InterviewWorkspace key={isGuest ? 'guest' : user?.id || 'anonymous'} {...props} />;
}

function InterviewWorkspace({ embedded = false, workspaceResumeId, onExit }: InterviewPageProps) {
  const navigate = useNavigate();
  const { resumeId } = useParams<{ resumeId?: string }>();
  const [searchParams] = useSearchParams();
  const { user, isGuest } = useUserStore();
  const resources = useInterviewResources(user?.id, workspaceResumeId || resumeId || searchParams.get('resumeId') || undefined, isGuest, searchParams.get('jobId') || undefined, searchParams.get('jobProfileId') || undefined);
  const interview = useInterviewSession(isGuest, user?.id, workspaceResumeId || resumeId || searchParams.get('resumeId') || undefined, searchParams.get('jobProfileId') || undefined);
  const workspace = useInterviewWorkspace(interview.sessionId);

  const [questionCount, setQuestionCount] = useState('');
  const [pdfPage, setPdfPage] = useState(1);
  const [toolWidth, setToolWidth] = useState(() => Math.min(INTERVIEW_TOOL_MAX_WIDTH, Math.max(INTERVIEW_TOOL_MIN_WIDTH, Number(localStorage.getItem('resume-pilot:interview-tool-width')) || 520)));
  const [resizing, setResizing] = useState(false);
  const [reportReadyOpen, setReportReadyOpen] = useState(false);
  const announcedReportId = useRef<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [simulation, setSimulation] = useState<{ enabled: boolean; detailed: boolean; coaching: boolean; list: ActiveRun[]; summaries: PracticeSummary[] } | null>(null);
  useEffect(() => {
    if (embedded || isGuest || !user?.id) return;
    let active = true;
    runs.capabilities().then(async caps => {
      const [list, summaries] = await Promise.all([
        typeof caps?.enabled === 'boolean' ? runs.list().catch(() => []) : [],
        typeof caps?.coaching === 'boolean' ? runs.summaries().catch(() => []) : [],
      ]);
      if (active) setSimulation({ enabled: caps?.enabled === true, detailed: caps?.detailed === true, coaching: caps?.coaching === true,
        list: Array.isArray(list) ? list : [], summaries: Array.isArray(summaries) ? summaries : [] });
    }).catch(() => {
      if (active) setSimulation({ enabled: false, detailed: false, coaching: false, list: [], summaries: [] });
    });
    return () => { active = false; };
  }, [embedded, isGuest, user?.id]);

  useEffect(() => {
    setPdfPage(1);
  }, [resources.resume?.id]);
  useEffect(() => {
    if (interview.sessionResumeId) resources.setSelectedResumeId(interview.sessionResumeId);
    if (interview.sessionId) setQuestionCount(interview.questionCountMode === 'adaptive' ? '' : String(interview.maxQuestions));
  }, [interview.maxQuestions, interview.questionCountMode, interview.sessionId, interview.sessionResumeId, resources.setSelectedResumeId]);
  useEffect(() => {
    if (!resizing) return;
    const resize = (event: MouseEvent) => setToolWidth(Math.min(INTERVIEW_TOOL_MAX_WIDTH, Math.max(INTERVIEW_TOOL_MIN_WIDTH, window.innerWidth - event.clientX)));
    const stop = () => { setResizing(false); document.body.style.cursor = ''; document.body.style.userSelect = ''; };
    document.body.style.cursor = 'col-resize'; document.body.style.userSelect = 'none';
    window.addEventListener('mousemove', resize); window.addEventListener('mouseup', stop);
    return () => { window.removeEventListener('mousemove', resize); window.removeEventListener('mouseup', stop); };
  }, [resizing]);
  useEffect(() => { localStorage.setItem('resume-pilot:interview-tool-width', String(toolWidth)); }, [toolWidth]);
  useEffect(() => {
    const result = interview.interviewResult;
    if (result?.status === 'completed' && result.report && announcedReportId.current !== result.id) {
      announcedReportId.current = result.id;
      setReportReadyOpen(true);
    }
  }, [interview.interviewResult]);

  if (resources.loading || interview.restoring) return <div className="flex h-[calc(100vh-4rem)] items-center justify-center"><Loader size="xl" color="#176B52" /></div>;

  const selectedResume = resources.resumes.find((item) => item.id === resources.selectedResumeId);
  const selectedProfile = resources.jobProfiles.find((item) => item.id === resources.selectedJobProfileId);
  const canStart = Boolean(selectedResume && (!isGuest || selectedResume.id === guestSampleResume.id) && !resources.profilePending && !resources.materialError && !interview.restoreError);
  const startInterview = () => {
    if (!selectedResume || !canStart) return;
    const parsedQuestionCount = questionCount === '' ? undefined : Number(questionCount);
    if (parsedQuestionCount !== undefined && (!Number.isInteger(parsedQuestionCount) || parsedQuestionCount < 3 || parsedQuestionCount > 10)) {
      notifications.show({ title: '题数无效', message: '请输入 3–10 之间的整数，或留空由 Agent 决定。', color: 'orange' });
      return;
    }
    interview.start({ resumeId: selectedResume.id, targetPosition: selectedProfile?.jobTitle,
      questionCount: parsedQuestionCount, jobProfileId: selectedProfile?.id, practiceTopic: searchParams.get('practice') || undefined });
  };
  const hasWorkspace = simulation && (simulation.enabled || simulation.coaching || !!simulation.list.length || !!simulation.summaries.length);
  const toolbar = <InterviewToolbar setup={!interview.sessionId && !interview.restoreError && !!hasWorkspace} resumes={resources.resumes} selectedResumeId={resources.selectedResumeId}
    jobProfiles={resources.jobProfiles} selectedJobProfileId={resources.selectedJobProfileId} questionCount={questionCount}
    questionCountMode={interview.questionCountMode} minQuestions={interview.minQuestions} maxQuestions={interview.maxQuestions}
    sessionId={interview.sessionId} answerCount={interview.answers.length} finishing={interview.finishing}
    uploading={resources.uploading} fileInputRef={fileInputRef}
    onSelectResume={resources.setSelectedResumeId} onSelectJobProfile={resources.selectJobProfile}
    onQuestionCountChange={setQuestionCount} onFileUpload={resources.uploadResume} onFinish={() => interview.finish()} />;

  if (!embedded && !interview.sessionId && !interview.isFinished) {
    if (user?.id && !isGuest && !interview.restoreError) {
      if (!simulation) return <div className="grid min-h-64 place-items-center"><Loader/></div>;
      if (hasWorkspace) return <SimulationWorkspace
        coaching={simulation.coaching} initialSummaries={simulation.summaries}
        legacyStart={<Button color="teal" loading={interview.starting} disabled={!canStart} onClick={startInterview}>开始面试</Button>}
        userId={user.id} enabled={simulation.enabled} detailed={simulation.detailed} initialList={simulation.list}
        toolbar={toolbar} resumeId={selectedResume?.id} jobProfileId={selectedProfile?.id}
        materialError={resources.uploading ? '正在导入简历…' : resources.profilePending ? '正在核对目标岗位…' : resources.materialError} questionCount={questionCount}/>;
    }
    return <div className="mx-auto max-w-5xl space-y-8 p-4 md:p-8">
      <section className="rounded-xl border border-border bg-surface p-5 md:p-7" aria-labelledby="interview-setup">
        <h1 id="interview-setup" className="text-2xl font-semibold">准备模拟面试</h1>
        <p className="mt-2 text-sm text-muted">选择本场使用的简历、岗位画像和题数。开始后会保留本场材料。</p>
        {isGuest && <p className="mt-2 text-xs text-muted">游客示例练习 · 问题与报告为演示数据。</p>}
        {toolbar}
        {resources.materialError && <p role="alert" className="mt-3 text-sm text-danger">{resources.materialError}</p>}
        {interview.restoreError && <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-danger"><p role="alert">{interview.restoreError}</p><button type="button" className="tool-button" onClick={interview.retryRestore}>重试恢复面试</button></div>}
        {!selectedResume && <p className="mt-3 text-sm text-muted">请选择一份可用简历。</p>}
        {isGuest && selectedResume && selectedResume.id !== guestSampleResume.id && <p className="mt-3 text-sm text-muted">游客练习请使用示例简历。登录后可使用自己的材料。</p>}
        <Button mt="md" color="teal" loading={interview.starting} disabled={!canStart} onClick={startInterview}>开始面试</Button>
      </section>
      <section aria-labelledby="interview-records">
        <h2 id="interview-records" className="mb-3 text-lg font-semibold">面试记录</h2>
        <InterviewHistoryPage />
      </section>
    </div>;
  }
  return <div className="interview-experience relative flex h-full min-h-0 flex-col bg-surface text-ink">
    {isGuest && <p className="shrink-0 border-b border-border bg-surface px-4 py-2 text-[11px] leading-5 text-muted">游客示例练习 · 问题与报告为演示数据。登录后可进行真实面试。</p>}
    <Modal opened={reportReadyOpen} onClose={() => setReportReadyOpen(false)} centered radius="lg" title={<span className="font-semibold text-[#17211D]">面试报告已生成</span>} overlayProps={{ backgroundOpacity: 0.42, blur: 2 }}>
      <div className="pb-1 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#E7F3EE] text-[#176B52]"><CheckCircle2 size={26}/></div>
        <Text mt="md" fw={600}>四维能力评价已完成</Text>
        <Text mt={6} size="sm" c="dimmed">查看技术深度、项目阐述、表达沟通和问题解决的得分与证据。</Text>
        <div className="mt-6 flex justify-end gap-3"><Button variant="subtle" color="gray" onClick={() => setReportReadyOpen(false)}>稍后查看</Button><Button color="#176B52" onClick={() => { setReportReadyOpen(false); if (!embedded) navigate(`/interviews/results/${interview.interviewResult?.id}`); }}>查看报告</Button></div>
      </div>
    </Modal>
    <div className="flex flex-1 overflow-hidden">
      <main className="relative flex min-w-0 flex-1 flex-col bg-surface-muted"><div className="min-h-0 flex-1">
        {interview.isFinished ? interview.interviewResult?.status === 'failed'
          ? <div className="flex h-full flex-col items-center justify-center gap-4 px-6 text-center"><Text fw={700} size="lg">报告生成失败</Text><Text size="sm" c="dimmed">完整问题和回答已经保存，不需要重新面试。</Text><Button onClick={interview.retryReport} loading={interview.finishing}>重新生成报告</Button></div>
          : <InterviewReport result={interview.interviewResult} questions={interview.questions} answers={interview.answers}
              generating={interview.finishing && !interview.interviewResult} onRestart={interview.restart} onBackHome={() => { if (onExit) onExit(); else { interview.restart(); navigate('/interviews'); } }}
              onImproveResume={(question) => navigate(`/resumes/${interview.sessionResumeId || resources.selectedResumeId}/edit?section=${encodeURIComponent(question.sectionKey)}`)}
              onPractice={(_question, topic) => { interview.restart(); if (embedded) { const next = new URLSearchParams(searchParams); next.set('practice', topic); navigate({ search: next.toString() }, { replace: true }); } else navigate(`/interviews/resume/${interview.sessionResumeId || resources.selectedResumeId}?practice=${encodeURIComponent(topic)}`); }} />
          : <InterviewChat questions={interview.questions} answers={interview.answers} currentQuestion={interview.currentQuestion}
              currentAnswer={interview.currentAnswer} submitting={interview.submitting} isThinking={interview.isThinking}
              streamStage={interview.streamStage}
              onAnswerChange={interview.setCurrentAnswer} onSubmitAnswer={interview.submitAnswer} getSectionName={getSectionName}
              sessionStarted={Boolean(interview.sessionId)} nextQuestionFailed={interview.nextQuestionFailed}
              onStart={startInterview} starting={interview.starting} canStart={canStart}
              onRetryNextQuestion={interview.retryNextQuestion} controls={toolbar} />}
      </div></main>

      {workspace.collapsed && <button type="button" onClick={() => workspace.selectPanel('resume')} aria-label="展开侧边栏" title="展开侧边栏" className="group absolute right-3 top-3 z-20 flex h-9 items-center overflow-hidden rounded-lg border border-border bg-surface px-2.5 text-xs font-medium text-muted shadow-sm transition-all hover:border-border-strong hover:bg-surface-raised focus-visible:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/25"><PanelRightOpen size={15} className="shrink-0"/><span className="max-w-0 overflow-hidden whitespace-nowrap opacity-0 transition-all duration-200 group-hover:ml-1.5 group-hover:max-w-24 group-hover:opacity-100 group-focus-visible:ml-1.5 group-focus-visible:max-w-24 group-focus-visible:opacity-100">展开侧边栏</span></button>}
      {!workspace.collapsed && <div role="separator" aria-orientation="vertical" aria-label="调整工具区域宽度" onMouseDown={() => setResizing(true)} className={`group relative z-30 w-1 shrink-0 cursor-col-resize bg-border transition-colors hover:bg-brand ${resizing ? 'bg-brand' : ''}`}><span className="absolute left-1/2 top-1/2 h-12 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-transparent group-hover:bg-brand/15"/></div>}
      <aside aria-hidden={workspace.collapsed} style={{ visibility: workspace.collapsed ? 'hidden' : 'visible', width: workspace.collapsed ? 0 : toolWidth }} className={`shrink-0 overflow-hidden bg-surface ${resizing ? '' : 'transition-[width,opacity] duration-300 ease-out motion-reduce:transition-none'} ${workspace.collapsed ? 'pointer-events-none opacity-0' : 'opacity-100'}`}>
        <div style={{ width: toolWidth }} className="h-full min-w-[340px]">
        <InterviewToolTabs activePanel={workspace.activePanel} onSelect={workspace.selectPanel} onCollapse={workspace.toggleCollapsed}/>
        <div className="h-[calc(100%-3rem)]">
        {workspace.activePanel === 'job' ? (interview.context ? <div className="p-4 text-sm">{interview.context.jobProfile ? `${interview.context.jobProfile.jobTitle} · 画像 V${interview.context.jobProfile.version}` : '通用岗位'}</div> : <JobProfilePanel profile={selectedProfile} />)
          : workspace.activePanel === 'transcript' ? <InterviewTranscriptPanel questions={interview.questions} answers={interview.answers} getSectionName={getSectionName} />
          : workspace.activePanel === 'notes' ? <InterviewNotesPanel notes={workspace.notes} sessionStarted={Boolean(interview.sessionId)} onChange={workspace.setNotes} />
          : <InterviewResumePreview resume={interview.context?.resumeContent ? { id: interview.sessionResumeId, title: interview.context.resumeTitle, content: interview.context.resumeContent } : isGuest ? resources.resume : null} highlightSection={interview.currentQuestion?.sectionKey} pdfPage={pdfPage}
              onPageChange={setPdfPage} />}
        </div>
        </div>
      </aside>
    </div>
  </div>;
}
