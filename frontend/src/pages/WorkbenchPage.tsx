import CrudButton from '@/components/common/CrudButton';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Menu, Modal, Select } from '@mantine/core';
import { ArrowUpRight, Columns2, FileCheck2, FileText, History, Plus, ScanText, UserRoundSearch, X } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { notification } from '@/components/common/Notification';
import { aiApi, type ChatReviewDraft } from '@/api/ai.api';
import { resumeApi } from '@/api/home.api';
import { getApiErrorMessage } from '@/utils/api-error';
import type { Resume } from '@/types/resume';
import { useUserStore } from '@/store/useUserStore';
import { guestWorkspace } from '@/services/guest-workspace';
import { contentToDocument } from '@/utils/resume-migration';
import { DocumentPreview } from '@/components/preview/DocumentPreview';
import InterviewReviewChat from '@/components/workbench/InterviewReviewChat';
import WorkbenchChat from '@/components/workbench/WorkbenchChat';
import JobCenterPage from './JobCenterPage';
import ChatTaskPanel, { type ChatTask } from '@/components/workbench/ChatTaskPanel';
import { jobApi } from '@/api/job.api';
import type { JobDescription, JobProfile } from '@/types/job';

type Tool = 'preview' | 'jd' | 'analysis' | 'changes';
const tools = [{ id: 'preview' as const, label: '简历预览', icon: FileText }, { id: 'jd' as const, label: 'JD 与岗位', icon: ScanText }, { id: 'analysis' as const, label: 'ATS 与评估', icon: FileCheck2 }, { id: 'changes' as const, label: '改动审阅', icon: History }];

export default function WorkbenchPage() {
  const [params] = useSearchParams();
  const { user, isLoggedIn, isGuest } = useUserStore();
  if (params.has('resultId')) {
    if (!isLoggedIn || isGuest) return <p className="p-6">请登录原面试账号后查看复盘。</p>;
    return <InterviewReviewChat key={user?.id + params.toString()} scope={{
      resultId: params.get('resultId') || '', questionId: params.get('questionId') || '',
      mode: params.get('mode') === 'retry' ? 'retry' : 'discuss',
    }}/>;
  }
  return <GeneralWorkbench/>;
}

function InterviewEntry({ disabled, resume, profile, chatId, review, onReview }: {
  disabled: boolean;
  resume: Resume | null;
  profile?: JobProfile;
  chatId?: string;
  review?: ChatReviewDraft | null;
  onReview: () => void;
}) {
  const navigate = useNavigate();
  const [pending, setPending] = useState<ChatReviewDraft>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  const prepare = () => {
    if (!active.current) return;
    setPending(undefined);
    setError('');
    const search = new URLSearchParams();
    if (resume) search.set('resumeId', resume.id);
    if (profile) {
      search.set('jobId', profile.jobDescriptionId);
      search.set('jobProfileId', profile.id);
    }
    navigate({ pathname: '/interviews', search: search.toString() });
  };
  const check = async () => {
    setBusy(true);
    setError('');
    try {
      let draft = review;
      if (draft === undefined && resume && chatId && chatId !== 'default') {
        const response = await aiApi.getReviewDraft(chatId);
        if (response.code !== 200) throw new Error(response.message);
        draft = response.data;
      }
      if (draft && draft.jobId === profile?.jobDescriptionId && draft.jobProfileId === profile.id) {
        setPending(draft);
      } else prepare();
    } catch (cause) {
      setError(getApiErrorMessage(cause, '无法核对审阅草稿，请返回审阅或使用正式版本。'));
    } finally { setBusy(false); }
  };
  const apply = async () => {
    if (!pending || !resume || busy) return;
    setBusy(true);
    setError('');
    try {
      const latest = await jobApi.getLatestMatch(pending.jobId, resume.id);
      if (!active.current) return;
      if (latest.code !== 200 || latest.data?.id !== pending.analysisId || latest.data.stale ||
          latest.data.resumeId !== resume.id || latest.data.jobProfileId !== pending.jobProfileId) {
        throw new Error('草稿对应的材料已变化，请返回审阅并重新匹配。');
      }
      const response = await jobApi.applyMatchOptimization(pending.jobId, {
        analysisId: pending.analysisId, requirementIndex: pending.requirementIndex, suggestedText: pending.text.trim(),
      });
      if (response.code !== 200) throw new Error(response.message);
      prepare();
    } catch (cause) {
      setError(getApiErrorMessage(cause, '应用失败，请返回审阅后重试。'));
    } finally { setBusy(false); }
  };
  const close = () => { setError(''); setPending(undefined); };
  return <>
    <Button color="teal" size="xs" radius="md" leftSection={<UserRoundSearch size={14}/>}
      disabled={disabled || !!(resume && chatId === 'default')} loading={busy} onClick={check}>准备面试</Button>
    <Modal centered opened={!!pending || !!error} onClose={() => !busy && close()} title="选择面试使用的简历">
      <div className="space-y-4 text-sm">
        {pending && <>
          <p>「{resume?.title}」有一条待核对的改动。应用后会更新正式简历并保存修改前的快照。</p>
          <p className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-canvas p-3">{pending.text}</p>
        </>}
        {error && <p role="alert" className="text-danger">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="subtle" disabled={busy} onClick={() => { close(); onReview(); }}>返回审阅</Button>
          <Button variant="light" disabled={busy} onClick={prepare}>使用正式版本</Button>
          {pending && <Button loading={busy} disabled={!pending.text.trim()} onClick={apply}>应用后准备面试</Button>}
        </div>
      </div>
    </Modal>
  </>;
}

function GeneralWorkbench() {
  const [params, setParams] = useSearchParams();
  const { user, isLoggedIn, isGuest } = useUserStore();
  const navigate = useNavigate();
  const [resumes, setResumes] = useState<Resume[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [openedTools, setOpenedTools] = useState<Tool[]>([]);
  const [activeTool, setActiveTool] = useState<Tool | null>(null);
  const [jobs, setJobs] = useState<JobDescription[]>([]);
  const [profile, setProfile] = useState<JobProfile>();
  const requestedTask = params.get('task');
  const task = requestedTask === 'jd' || requestedTask === 'ats' || requestedTask === 'match' ? requestedTask : undefined;
  const [jobError, setJobError] = useState('');
  const [jobsLoaded, setJobsLoaded] = useState(false);
  const jobId = params.get('jobId') || '';
  const requestedProfileId = params.get('jobProfileId') || '';
  const job = jobs.find((item) => item.id === jobId);
  const confirmedProfile = profile?.jobDescriptionId === job?.id ? profile : undefined;
  const resumeId = params.get('resume') || '';
  const conversationId = params.get('chat') || 'default';
  const [review, setReview] = useState<ChatReviewDraft | null>();
  const [reviewBusy, setReviewBusy] = useState(false);
  const reviewChanged = useCallback((value: ChatReviewDraft | null | undefined, busy: boolean) => {
    setReview(value);
    setReviewBusy(busy);
  }, []);
  const selected = resumes.find((resume) => resume.id === resumeId) || null;
  const document = useMemo(() => {
    if (!selected || selected.content?.isUploadedFile) return null;
    const result = contentToDocument(selected.content, null, selected.template_id || 'classic');
    result.id = selected.id; result.title = selected.title; return result;
  }, [selected]);
  useEffect(() => {
    let active = true;
    setLoading(true); setLoadError('');
    const request = isGuest ? guestWorkspace.listResumes() : isLoggedIn ? resumeApi.getUserResumes().then((response) => { if (response.code !== 200) throw new Error(response.message); return response.data || []; }) : Promise.resolve([]);
    request.then((items) => { if (active) setResumes(items); }).catch(() => { if (active) setLoadError('简历列表加载失败，请返回首页刷新后重试。'); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [isGuest, isLoggedIn, user?.id]);
  useEffect(() => {
    let active = true;
    const request = isGuest ? guestWorkspace.listJobs() : isLoggedIn ? jobApi.list().then((response) => {
      if (response.code !== 200) throw new Error(response.message);
      return response.data;
    }) : Promise.resolve([]);
    setJobsLoaded(false);
    request.then((items) => { if (active) { setJobs(items); setJobsLoaded(true); } })
      .catch(() => { if (active) setJobError('岗位列表加载失败，请刷新后重试。'); });
    return () => { active = false; };
  }, [isGuest, isLoggedIn, user?.id]);

  useEffect(() => {
    let active = true;
    setProfile(undefined);
    setJobError('');
    if (!job) return;
    const versions = isGuest ? Promise.resolve(job.latestProfile ? [job.latestProfile] : []) : jobApi.listProfiles(job.id).then((response) => {
      if (response.code !== 200) throw new Error(response.message);
      return response.data;
    });
    versions.then((items) => {
      if (!active) return;
      const confirmed = items.find((item) => item.status === 'confirmed' && (!requestedProfileId || item.id === requestedProfileId));
      setProfile(confirmed);
      if (requestedProfileId && !confirmed) setJobError('传入的岗位画像已经更新或不可用，请重新选择岗位。');
    }).catch(() => { if (active) setJobError('岗位画像加载失败，请重新选择岗位。'); });
    return () => { active = false; };
  }, [isGuest, job, requestedProfileId]);

  const selectJob = (id: string, closeTask = false) => setParams((current) => {
    const next = new URLSearchParams(current);
    next.delete('jobProfileId');
    if (closeTask) next.delete('task');
    if (id) next.set('jobId', id);
    else next.delete('jobId');
    return next;
  });
  const openTask = (task: ChatTask) => {
    setActiveTool(null);
    setParams((current) => { const next = new URLSearchParams(current); next.set('task', task); return next; });
  };
  const openTool = (tool: Tool) => { setOpenedTools((current) => current.includes(tool) ? current : [...current, tool]); setActiveTool(tool); };
  const closeTool = (tool: Tool) => { const next = openedTools.filter((item) => item !== tool); setOpenedTools(next); setActiveTool(next[next.length - 1] || null); };

  return <div className="workbench-page flex h-full min-h-0 flex-col bg-surface">
    <header className="flex min-h-16 shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 md:px-8 md:py-3.5">
      <div className="flex min-w-0 items-center gap-3"><span className="hidden text-sm font-semibold sm:inline">Chat</span><Select aria-label="选择工作区简历" placeholder={loading ? '加载简历…' : '通用对话 · 未选择简历'} value={selected?.id || null} clearable disabled={loading} onChange={(id) => { setParams((current) => { const next = new URLSearchParams(current); if (id) next.set('resume', id); else next.delete('resume'); next.delete('chat'); return next; }); }} data={resumes.map((resume) => ({ value: resume.id, label: resume.title }))} clearButtonProps={{ 'aria-label': '切换为通用对话' }} className="w-[145px] sm:w-[220px]" size="sm" searchable/><Select aria-label="选择目标岗位" placeholder="选择目标岗位" value={job?.id || null} clearable searchable size="sm" className="w-[145px] sm:w-[210px]" data={jobs.map((item) => ({ value: item.id, label: item.title || '未命名岗位' }))} onChange={(id) => selectJob(id || '')} /></div>
      <div className="flex items-center gap-2 md:gap-2.5"><CrudButton iconOnly aria-label="新建对话" title="新建对话" disabled={loading || Boolean(resumeId && !selected)} onClick={() => { void (async () => { const id = isLoggedIn ? (await aiApi.createConversation(selected?.id)).data.id : crypto.randomUUID(); setParams((current) => { const next = new URLSearchParams(current); next.set('chat', id); return next; }); })().catch(() => setLoadError('新建对话失败，请稍后重试')); }}><Plus size={18}/></CrudButton>
        <Menu position="bottom-end" shadow="md"><Menu.Target><button className="tool-button" aria-label="添加工具"><Columns2 size={15}/><span className="hidden sm:inline">添加工具</span></button></Menu.Target><Menu.Dropdown><Menu.Label>工作台工具</Menu.Label>{tools.map(({ id, label, icon: Icon }) => <Menu.Item key={id} leftSection={<Icon size={15}/>} onClick={() => openTool(id)}>{label}{openedTools.includes(id) ? ' · 已添加' : ''}</Menu.Item>)}</Menu.Dropdown></Menu>
        {selected && <CrudButton className="hidden lg:flex" onClick={() => navigate(`/resumes/${selected.id}/edit`)}><ArrowUpRight size={14}/>{document?.markdown && 'error' in document.markdown ? '只读预览' : '手动编辑'}</CrudButton>}
        <InterviewEntry key={[user?.id, resumeId, conversationId, jobId, confirmedProfile?.id].join(':')}
          disabled={reviewBusy || !!(resumeId && !selected) || !!(jobId && !confirmedProfile)}
          resume={selected} profile={confirmedProfile} review={review}
          chatId={isLoggedIn && !isGuest ? conversationId : undefined}
          onReview={() => openTask('match')} />
      </div>
    </header>
    {!loading && resumeId && !selected && <p role="alert" className="border-b border-border px-5 py-2 text-xs text-danger">当前简历不存在或无权访问，请选择其他简历或切换为通用对话。</p>}
    {loadError && <p role="alert" className="border-b border-border px-5 py-2 text-xs text-danger">{loadError}</p>}
    {!jobError && jobsLoaded && jobId && !job && <p role="alert" className="border-b border-border px-5 py-2 text-sm text-danger">传入的岗位不存在或无权访问，请重新选择。</p>}
    {job && !confirmedProfile && !jobError && <p className="border-b border-border px-5 py-2 text-xs text-muted"><Link to={`/jobs?jobId=${encodeURIComponent(job.id)}`} className="text-brand underline">前往岗位信息</Link>确认画像后可匹配和准备面试。</p>}
    {jobError && <p role="alert" className="border-b border-border px-5 py-2 text-sm text-danger">{jobError}</p>}
    <div className="relative flex min-h-0 flex-1">
      <section className={`min-h-0 min-w-0 flex-1 ${activeTool ? 'hidden xl:block' : ''}`}>{!loading && !(resumeId && !selected) && <WorkbenchChat key={`${user?.id || 'guest'}:${resumeId}:${conversationId}`} resume={selected} conversationId={conversationId} invalidJobContext={Boolean(jobId && !confirmedProfile)} jobContext={job && confirmedProfile ? { jobId: job.id, jobProfileId: confirmedProfile.id } : undefined} onOpenTool={openTool} onTask={openTask} taskPanel={task && <ChatTaskPanel onReviewChange={reviewChanged} key={`${user?.id || 'guest'}:${conversationId}:${resumeId}:${jobId}:${confirmedProfile?.id || ''}:${task}`} task={task} conversationId={conversationId} draftKey={`resume-pilot:chat-jd:${user?.id || 'guest'}:${conversationId}:${resumeId}`} resume={selected} job={job} profile={confirmedProfile} isLoggedIn={isLoggedIn} onJobCreated={(item) => { setJobs((current) => [item, ...current]); selectJob(item.id, true); notification.success('JD 已保存到岗位信息'); }} onResumeChanged={(item) => setResumes((current) => current.map((entry) => entry.id === item.id ? item : entry))} />}/>}</section>
      {activeTool && <aside aria-label="工作台工具面板" className="workbench-tool flex min-h-0 w-full flex-col border-l border-border bg-canvas xl:w-[55%] xl:max-w-[840px]">
        <div className="flex min-h-12 shrink-0 items-center justify-between gap-2 overflow-x-auto border-b border-border bg-surface px-3 md:px-4"><div role="tablist" aria-label="已添加工具" className="flex min-w-0 items-center gap-1">{openedTools.map((tool) => <button role="tab" id={`tool-tab-${tool}`} aria-controls="workbench-tool-content" tabIndex={activeTool === tool ? 0 : -1} aria-selected={activeTool === tool} key={tool} onClick={() => setActiveTool(tool)} onKeyDown={(event) => { if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return; event.preventDefault(); const index = openedTools.indexOf(tool); const next = event.key === 'Home' ? 0 : event.key === 'End' ? openedTools.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + openedTools.length) % openedTools.length; setActiveTool(openedTools[next]); event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus(); }} className={`whitespace-nowrap rounded-md px-3 py-2 text-xs font-medium ${activeTool === tool ? 'bg-surface-muted text-ink' : 'text-muted hover:bg-surface-muted'}`}>{tools.find((item) => item.id === tool)?.label}</button>)}</div><button aria-label="关闭当前工具" className="tool-icon-button" onClick={() => closeTool(activeTool)}><X size={15}/></button></div>
        <div id="workbench-tool-content" role="tabpanel" aria-labelledby={`tool-tab-${activeTool}`} className="min-h-0 flex-1 overflow-auto">
          {openedTools.includes('jd') || openedTools.includes('analysis') ? <div className={activeTool === 'jd' || activeTool === 'analysis' ? 'h-full' : 'hidden'}><JobCenterPage key={jobId} embedded initialJobId={jobId || undefined} initialResumeId={selected?.id} initialView={activeTool === 'analysis' ? 'match' : 'profile'}/></div> : null}
          {activeTool === 'preview' && (selected ? document ? <div className="p-4 sm:p-6 md:p-7"><div className="mb-4 flex items-center justify-between gap-2 text-xs text-muted"><span>{selected.title} · 当前已保存内容</span><CrudButton onClick={() => navigate(`/resumes/${selected.id}/edit`)}>{document?.markdown && 'error' in document.markdown ? '只读预览' : '手动编辑'}<ArrowUpRight size={12}/></CrudButton></div><DocumentPreview document={document}/></div> : <div className="tool-empty"><FileText size={28}/><h2>这是一份导入文件</h2><p>在首页打开文件预览，或选择可编辑的简历。</p><button className="tool-button" onClick={() => navigate('/resumes')}>打开首页</button></div> : <div className="tool-empty"><FileText size={28}/><h2>选择一份简历</h2><p>使用上方选择器，预览将跟随当前工作区。</p><button className="tool-button" onClick={() => navigate('/resumes')}>创建或导入简历</button></div>)}
          {activeTool === 'changes' && <div className="tool-empty"><History size={27}/><h2>当前没有待审阅的改动</h2><p>结构化 Agent 修改接入后，将在这里逐项应用或撤销。普通聊天回复不会自动写入简历。</p>{selected && <button className="tool-button" onClick={() => navigate(`/resumes/${selected.id}/optimizations`)}>查看已有优化历史<ArrowUpRight size={13}/></button>}</div>}
        </div>
        <button className="border-t border-border py-3 text-xs text-muted hover:text-ink xl:hidden" onClick={() => setActiveTool(null)}>返回对话</button>
      </aside>}
    </div>
  </div>;
}
