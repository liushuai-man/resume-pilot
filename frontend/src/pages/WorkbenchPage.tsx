import { useEffect, useMemo, useState } from 'react';
import { Button, Menu, Select } from '@mantine/core';
import { ArrowUpRight, Columns2, FileCheck2, FileText, History, MessageSquare, Plus, ScanText, UserRoundSearch, X } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { aiApi } from '@/api/ai.api';
import { resumeApi } from '@/api/home.api';
import type { Resume } from '@/types/resume';
import { useUserStore } from '@/store/useUserStore';
import { guestWorkspace } from '@/services/guest-workspace';
import { contentToDocument } from '@/utils/resume-migration';
import { DocumentPreview } from '@/components/preview/DocumentPreview';
import WorkbenchChat from '@/components/workbench/WorkbenchChat';
import JobCenterPage from './JobCenterPage';
import InterviewPage from './InterviewPage';

type Tool = 'preview' | 'jd' | 'analysis' | 'changes';
const tools = [{ id: 'preview' as const, label: '简历预览', icon: FileText }, { id: 'jd' as const, label: 'JD 与岗位', icon: ScanText }, { id: 'analysis' as const, label: 'ATS 与评估', icon: FileCheck2 }, { id: 'changes' as const, label: '改动审阅', icon: History }];

export default function WorkbenchPage() {
  const [params, setParams] = useSearchParams();
  const { user, isLoggedIn, isGuest } = useUserStore();
  const navigate = useNavigate();
  const [resumes, setResumes] = useState<Resume[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [openedTools, setOpenedTools] = useState<Tool[]>([]);
  const [activeTool, setActiveTool] = useState<Tool | null>(null);
  const [interviewResume, setInterviewResume] = useState<string | null>(null);
  const [mode, setMode] = useState<'chat' | 'interview'>('chat');
  const resumeId = params.get('resume') || '';
  const conversationId = params.get('chat') || 'default';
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
  const openTool = (tool: Tool) => { setOpenedTools((current) => current.includes(tool) ? current : [...current, tool]); setActiveTool(tool); setMode('chat'); };
  const closeTool = (tool: Tool) => { const next = openedTools.filter((item) => item !== tool); setOpenedTools(next); setActiveTool(next[next.length - 1] || null); };

  return <div className="workbench-page flex h-full min-h-0 flex-col bg-surface">
    <header className="flex min-h-16 shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 md:px-8 md:py-3.5">
      <div className="flex min-w-0 items-center gap-3"><span className="hidden text-sm font-semibold sm:inline">Chat</span><Select aria-label="选择工作区简历" placeholder={loading ? '加载简历…' : '通用对话 · 未选择简历'} value={selected?.id || null} clearable disabled={loading || mode === 'interview'} onChange={(id) => { setParams((current) => { const next = new URLSearchParams(current); if (id) next.set('resume', id); else next.delete('resume'); next.delete('chat'); return next; }); }} data={resumes.map((resume) => ({ value: resume.id, label: resume.title }))} clearButtonProps={{ 'aria-label': '切换为通用对话' }} className="w-[154px] sm:w-[240px]" size="sm" searchable/></div>
      <div className="flex items-center gap-2 md:gap-2.5"><button aria-label="新建对话" title="新建对话" className="tool-icon-button" disabled={loading || Boolean(resumeId && !selected)} onClick={() => { void (async () => { const id = isLoggedIn ? (await aiApi.createConversation(selected?.id)).data.id : crypto.randomUUID(); setMode('chat'); setParams((current) => { const next = new URLSearchParams(current); next.set('chat', id); return next; }); })().catch(() => setLoadError('新建对话失败，请稍后重试')); }}><Plus size={18}/></button>
        <Menu position="bottom-end" shadow="md"><Menu.Target><button className="tool-button" aria-label="添加工具"><Columns2 size={15}/><span className="hidden sm:inline">添加工具</span></button></Menu.Target><Menu.Dropdown><Menu.Label>工作台工具</Menu.Label>{tools.map(({ id, label, icon: Icon }) => <Menu.Item key={id} leftSection={<Icon size={15}/>} onClick={() => openTool(id)}>{label}{openedTools.includes(id) ? ' · 已添加' : ''}</Menu.Item>)}</Menu.Dropdown></Menu>
        {selected && <button className="tool-button hidden lg:flex" onClick={() => navigate(`/resumes/${selected.id}/edit`)}><ArrowUpRight size={14}/>手动编辑</button>}
        <Button color="teal" size="xs" radius="md" leftSection={<UserRoundSearch size={14}/>} onClick={() => { setInterviewResume((current) => current ?? selected?.id ?? ''); setMode('interview'); }}>{interviewResume === null ? '开始面试' : '返回面试'}</Button>
      </div>
    </header>
    {!loading && resumeId && !selected && <p role="alert" className="border-b border-border px-5 py-2 text-xs text-danger">当前简历不存在或无权访问，请选择其他简历或切换为通用对话。</p>}
    {loadError && <p role="alert" className="border-b border-border px-5 py-2 text-xs text-danger">{loadError}</p>}
    {interviewResume !== null && <div className="flex shrink-0 items-center gap-5 border-b border-border px-5 py-2 text-xs"><button className={`flex items-center gap-1.5 ${mode === 'chat' ? 'font-medium text-ink' : 'text-muted'}`} onClick={() => setMode('chat')}><MessageSquare size={13}/>协作对话</button><button className={`flex items-center gap-1.5 ${mode === 'interview' ? 'font-medium text-brand' : 'text-muted'}`} onClick={() => setMode('interview')}><UserRoundSearch size={13}/>面试练习</button><span className="ml-auto hidden text-subtle sm:block">面试使用本场准备材料</span></div>}
    <div className={`min-h-0 flex-1 ${mode !== 'interview' ? 'hidden' : ''}`}>{interviewResume !== null && <InterviewPage embedded workspaceResumeId={interviewResume || undefined} onExit={() => setMode('chat')}/>}</div>
    <div className={`relative min-h-0 flex-1 ${mode === 'chat' ? 'flex' : 'hidden'}`}>
      <section className={`min-h-0 min-w-0 flex-1 ${activeTool ? 'hidden xl:block' : ''}`}>{!loading && !(resumeId && !selected) && <WorkbenchChat key={`${user?.id || 'guest'}:${resumeId}:${conversationId}`} resume={selected} conversationId={conversationId} onOpenTool={openTool}/>}</section>
      {activeTool && <aside aria-label="工作台工具面板" className="workbench-tool flex min-h-0 w-full flex-col border-l border-border bg-canvas xl:w-[55%] xl:max-w-[840px]">
        <div className="flex min-h-12 shrink-0 items-center justify-between gap-2 overflow-x-auto border-b border-border bg-surface px-3 md:px-4"><div role="tablist" aria-label="已添加工具" className="flex min-w-0 items-center gap-1">{openedTools.map((tool) => <button role="tab" id={`tool-tab-${tool}`} aria-controls="workbench-tool-content" tabIndex={activeTool === tool ? 0 : -1} aria-selected={activeTool === tool} key={tool} onClick={() => setActiveTool(tool)} onKeyDown={(event) => { if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return; event.preventDefault(); const index = openedTools.indexOf(tool); const next = event.key === 'Home' ? 0 : event.key === 'End' ? openedTools.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + openedTools.length) % openedTools.length; setActiveTool(openedTools[next]); event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus(); }} className={`whitespace-nowrap rounded-md px-3 py-2 text-xs font-medium ${activeTool === tool ? 'bg-surface-muted text-ink' : 'text-muted hover:bg-surface-muted'}`}>{tools.find((item) => item.id === tool)?.label}</button>)}</div><button aria-label="关闭当前工具" className="tool-icon-button" onClick={() => closeTool(activeTool)}><X size={15}/></button></div>
        <div id="workbench-tool-content" role="tabpanel" aria-labelledby={`tool-tab-${activeTool}`} className="min-h-0 flex-1 overflow-auto">
          {openedTools.includes('jd') || openedTools.includes('analysis') ? <div className={activeTool === 'jd' || activeTool === 'analysis' ? 'h-full' : 'hidden'}><JobCenterPage embedded initialResumeId={selected?.id} initialView={activeTool === 'analysis' ? 'match' : 'profile'}/></div> : null}
          {activeTool === 'preview' && (selected ? document ? <div className="p-4 sm:p-6 md:p-7"><div className="mb-4 flex items-center justify-between gap-2 text-xs text-muted"><span>{selected.title} · 当前已保存内容</span><button className="inline-flex items-center gap-1 text-brand" onClick={() => navigate(`/resumes/${selected.id}/edit`)}>手动编辑<ArrowUpRight size={12}/></button></div><DocumentPreview document={document}/></div> : <div className="tool-empty"><FileText size={28}/><h2>这是一份导入文件</h2><p>在首页打开文件预览，或选择可编辑的简历。</p><button className="tool-button" onClick={() => navigate('/resumes')}>打开首页</button></div> : <div className="tool-empty"><FileText size={28}/><h2>选择一份简历</h2><p>使用上方选择器，预览将跟随当前工作区。</p><button className="tool-button" onClick={() => navigate('/resumes')}>创建或导入简历</button></div>)}
          {activeTool === 'changes' && <div className="tool-empty"><History size={27}/><h2>当前没有待审阅的改动</h2><p>结构化 Agent 修改接入后，将在这里逐项应用或撤销。普通聊天回复不会自动写入简历。</p>{selected && <button className="tool-button" onClick={() => navigate(`/resumes/${selected.id}/optimizations`)}>查看已有优化历史<ArrowUpRight size={13}/></button>}</div>}
        </div>
        <button className="border-t border-border py-3 text-xs text-muted hover:text-ink xl:hidden" onClick={() => setActiveTool(null)}>返回对话</button>
      </aside>}
    </div>
  </div>;
}
