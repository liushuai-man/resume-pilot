import { useEffect, useRef, useState } from 'react';
import { ArrowUp, FileSearch, LogIn, MessageSquare, Square, UserRound } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { aiApi } from '@/api/ai.api';
import type { Resume } from '@/types/resume';
import { useUserStore } from '@/store/useUserStore';
import MarkdownContent from '@/components/common/MarkdownContent';
import { getApiErrorMessage } from '@/utils/api-error';

interface Message { id: string; role: 'user' | 'assistant'; content: string; status: 'done' | 'streaming' | 'stopped' | 'failed'; }
interface Props { resume: Resume | null; conversationId: string; onOpenTool: (tool: 'jd' | 'analysis' | 'preview') => void; }

export default function WorkbenchChat({ resume, conversationId, onOpenTool }: Props) {
  const { user, isLoggedIn } = useUserStore();
  const navigate = useNavigate();
  const scope = `${user?.id || 'guest'}:${resume?.id || 'general'}:${conversationId}`;
  const storageKey = `resume-pilot:workbench-chat:${scope}`;
  const [messages, setMessages] = useState<Message[]>(() => {
    try {
      const value: unknown = JSON.parse(sessionStorage.getItem(storageKey) || '[]');
      return Array.isArray(value) ? value.filter((item): item is Message => item && typeof item.id === 'string' && ['user', 'assistant'].includes(item.role) && typeof item.content === 'string').slice(-60).map((item) => ({ ...item, status: item.status === 'streaming' ? 'stopped' : item.status })) : [];
    } catch { return []; }
  });
  const [input, setInput] = useState(() => { try { return sessionStorage.getItem(`${storageKey}:draft`) || ''; } catch { return ''; } });
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const [needsLogin, setNeedsLogin] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const latestMessages = useRef(messages);
  latestMessages.current = messages;
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => abortRef.current?.abort(), []);
  useEffect(() => {
    const save = () => { try { sessionStorage.setItem(storageKey, JSON.stringify(latestMessages.current.slice(-60))); } catch { /* The in-memory conversation remains usable. */ } };
    window.addEventListener('pagehide', save);
    return () => { if (saveTimer.current) clearTimeout(saveTimer.current); save(); window.removeEventListener('pagehide', save); };
  }, [storageKey]);
  useEffect(() => {
    if (saveTimer.current) return;
    saveTimer.current = setTimeout(() => { saveTimer.current = null; try { sessionStorage.setItem(storageKey, JSON.stringify(latestMessages.current.slice(-60))); } catch { /* Storage is optional. */ } }, 150);
  }, [messages, storageKey]);
  useEffect(() => { try { if (input) sessionStorage.setItem(`${storageKey}:draft`, input); else sessionStorage.removeItem(`${storageKey}:draft`); } catch { /* Storage is optional. */ } }, [input, storageKey]);
  useEffect(() => { bottomRef.current?.scrollIntoView({ block: 'end', behavior: 'auto' }); }, [messages]);

  const send = async () => {
    const text = input.trim();
    if (!text || running) return;
    if (!isLoggedIn) { setNeedsLogin(true); return; }
    const assistantId = crypto.randomUUID();
    const history = [...messages.filter((item) => item.status === 'done'), { role: 'user' as const, content: text }].map(({ role, content }) => ({ role, content }));
    setMessages((current) => [...current, { id: crypto.randomUUID(), role: 'user', content: text, status: 'done' }, { id: assistantId, role: 'assistant', content: '', status: 'streaming' }]);
    setInput(''); setError(''); setRunning(true);
    const controller = new AbortController(); abortRef.current = controller;
    try {
      const content = await aiApi.chatStream({ sessionId: `workbench-${scope}`, resumeId: resume?.id, resumeContent: resume?.content, messages: history }, {
        onDelta: (delta) => { if (!controller.signal.aborted) setMessages((current) => current.map((item) => item.id === assistantId ? { ...item, content: item.content + delta } : item)); },
      }, controller.signal);
      if (!controller.signal.aborted) setMessages((current) => current.map((item) => item.id === assistantId ? { ...item, content, status: 'done' } : item));
    } catch (cause) {
      const stopped = controller.signal.aborted;
      setMessages((current) => current.map((item) => item.id === assistantId ? { ...item, status: stopped ? 'stopped' : 'failed' } : item));
      if (!stopped) { setError(getApiErrorMessage(cause, '对话未完成，请检查模型连接后重试')); setInput(text); }
    } finally { if (abortRef.current === controller) { abortRef.current = null; setRunning(false); } }
  };

  return <div className="flex h-full min-h-0 flex-col">
    <div className="min-h-0 flex-1 overflow-y-auto px-5 py-8 sm:px-8 md:px-9" aria-label="Agent 对话">
      {messages.length === 0 ? <div className="mx-auto flex h-full min-h-[220px] max-w-2xl flex-col justify-center pb-8">
        <span className="mb-5 flex h-10 w-10 items-center justify-center rounded-xl border border-border text-ink"><MessageSquare size={21} strokeWidth={1.5}/></span>
        <h1 className="text-[27px] font-semibold leading-snug tracking-tight sm:text-[32px]">{resume ? '一起打磨这份简历。' : '今天，想从哪里开始？'}</h1>
        <p className="mt-3 max-w-md text-sm leading-7 text-muted">{resume ? '聊聊你的修改目标，或添加工具查看简历、岗位和评估。' : '聊聊求职准备与新的想法。选择一份简历，进入它的工作区。'}</p>
        <div className="mt-7 flex flex-wrap gap-2"><button onClick={() => setInput(resume ? '帮我检查这份简历的表达，指出最值得改进的地方，不要新增事实。' : '帮我梳理下一阶段的求职准备计划。')} className="suggestion-chip"><MessageSquare size={14}/>{resume ? '检查简历表达' : '梳理求职计划'}</button><button onClick={() => onOpenTool('jd')} className="suggestion-chip"><FileSearch size={14}/>整理目标岗位</button></div>
      </div> : <div className="mx-auto max-w-2xl space-y-8 md:space-y-9">{messages.map((message) => <article key={message.id} className="flex gap-3 md:gap-4"><span className={`mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${message.role === 'assistant' ? 'bg-ink text-surface' : 'bg-surface-muted text-muted'}`}>{message.role === 'assistant' ? <MessageSquare size={15}/> : <UserRound size={15}/>}</span><div className="min-w-0 flex-1 text-sm leading-7"><p className="mb-1 text-xs font-medium text-muted">{message.role === 'user' ? '你' : 'Resume Pilot'}</p>{message.content ? <MarkdownContent content={message.content}/> : message.status === 'streaming' ? <span className="animate-pulse text-subtle">正在思考…</span> : null}{message.status === 'stopped' && <p className="mt-2 text-xs text-subtle">已停止生成</p>}{message.status === 'failed' && <p className="mt-2 text-xs text-danger">这次回复未完成</p>}</div></article>)}<div ref={bottomRef}/></div>}
    </div>
    <div className="mx-auto w-full max-w-[800px] shrink-0 px-4 pb-4 sm:px-7 sm:pb-6 md:px-8 md:pb-7">
      {needsLogin && <div role="status" className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-canvas px-4 py-3 text-xs"><span className="text-muted">连接账号和模型后，即可开始真实对话。你的输入已保留。</span><button className="inline-flex items-center gap-1.5 font-medium text-brand" onClick={() => navigate('/auth/login', { state: { from: window.location.pathname + window.location.search } })}><LogIn size={14}/>登录并连接</button></div>}
      {error && <p role="alert" className="mb-2 text-xs text-danger">{error}</p>}
      <form onSubmit={(event) => { event.preventDefault(); void send(); }} className="composer-box">
        <textarea aria-label="向 Agent 发送消息" placeholder={resume ? '描述你想调整的地方…' : '聊聊你的想法，或选择一份简历…'} value={input} onChange={(event) => setInput(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(); } }} rows={2} className="w-full resize-none bg-transparent px-1 pt-1 text-sm leading-6 outline-none placeholder:text-subtle"/>
        <div className="mt-3 flex items-center justify-between gap-3"><span className="truncate text-[11px] text-subtle">{resume ? `当前简历 · ${resume.title}` : '通用对话'}<span className="hidden sm:inline"> · 会话保留在当前标签页</span></span>{running ? <button type="button" aria-label="停止生成" onClick={() => abortRef.current?.abort()} className="composer-send"><Square size={13} fill="currentColor"/></button> : <button type="submit" aria-label="发送消息" disabled={!input.trim()} className="composer-send"><ArrowUp size={18}/></button>}</div>
      </form><p className="mt-2 text-center text-[10px] text-subtle">AI 可能出错。重要经历与修改内容，请核对后使用。</p>
    </div>
  </div>;
}
