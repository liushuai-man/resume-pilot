import CrudButton from '@/components/common/CrudButton';
import { useEffect, useRef, useState } from 'react';
import { ArrowUp, FileSearch, LogIn, MessageSquare, Square, UserRound } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { aiApi, type ReviewScope, type Conversation } from '@/api/ai.api';
import type { Resume } from '@/types/resume';
import { useUserStore } from '@/store/useUserStore';
import MarkdownContent from '@/components/common/MarkdownContent';
import { chatTaskFor, type ChatTask } from './ChatTaskPanel';
import { getApiErrorMessage } from '@/utils/api-error';

type JobScope = { jobId: string; jobProfileId: string };
const jobScopeKey = (scope?: JobScope) => scope ? `${scope.jobId}:${scope.jobProfileId}` : '';
interface Message { review?: ReviewScope; id: string; role: 'user' | 'assistant'; content: string; status: 'done' | 'streaming' | 'stopped' | 'failed'; requestId?: string; jobScope?: JobScope; }
interface Props { review?: ReviewScope; onUnavailable?: () => void; resume: Resume | null; conversationId: string; onOpenTool: (tool: 'jd' | 'analysis' | 'preview') => void; onTask: (task: ChatTask) => void; taskPanel?: React.ReactNode; jobContext?: JobScope; invalidJobContext?: boolean; }

export default function WorkbenchChat({ review, onUnavailable, resume, conversationId, onOpenTool, onTask, taskPanel, jobContext, invalidJobContext }: Props) {
  const { user, isLoggedIn } = useUserStore();
  const navigate = useNavigate();
  const [, setParams] = useSearchParams();
  const scope = `${user?.id || 'guest'}:${resume?.id || 'general'}:${conversationId}`;
  const storageKey = `resume-pilot:workbench-chat:${scope}` + (review ? ':' + review.questionId + ':' + review.mode : '');
  // Old local messages are retained in storage, never silently uploaded.
  const [messages, setMessages] = useState<Message[]>([]);
  const [sessions, setSessions] = useState<Conversation[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [loading, setLoading] = useState(isLoggedIn);
  const [reload, setReload] = useState(0);
  const pending = useRef<{ id: string; text: string; scope: string } | null>(null);
  const [input, setInput] = useState(() => { try { return sessionStorage.getItem(`${storageKey}:draft`) || ''; } catch { return ''; } });
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const [needsLogin, setNeedsLogin] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  useEffect(() => () => abortRef.current?.abort(), []);
  useEffect(() => {
    if (!isLoggedIn) { setLoading(false); return; }
    let active = true;
    setSessionId(null);
    setLoading(true); setError('');
    let selectingConversation = false;
    void (async () => {
      const list = review ? { data: [] } : await aiApi.listConversations(resume?.id);
      if (!active) return;
      setSessions(list.data);
      const id = conversationId === 'default' ? list.data[0]?.id || (await aiApi.createConversation(resume?.id)).data.id : conversationId;
      if (!active) return;
      if (conversationId === 'default') {
        selectingConversation = true;
        setParams((current) => { const next = new URLSearchParams(current); next.set('chat', id); return next; }, { replace: true });
        return;
      }
      const detail = await aiApi.getConversation(id, review);
      if (!active) return;
      if ((detail.data.resumeId || null) !== (resume?.id || null)) throw new Error('会话不属于当前简历工作区');
      setSessionId(id); setMessages(detail.data.messages);
      const last = detail.data.messages[detail.data.messages.length - 1];
      const previous = detail.data.messages[detail.data.messages.length - 2];
      pending.current = last?.status === 'failed' && last.review?.mode === review?.mode && previous?.role === 'user' ? { id: last.requestId, text: previous.content, scope: jobScopeKey(previous.jobScope) } : null;
    })().catch((cause) => { if (active && review) onUnavailable?.(); else if (active) setError(getApiErrorMessage(cause, '会话加载失败，请重试')); }).finally(() => { if (active && !selectingConversation) setLoading(false); });
    return () => { active = false; };
  }, [isLoggedIn, resume?.id, conversationId, reload, setParams]);
  useEffect(() => { try { if (input) sessionStorage.setItem(`${storageKey}:draft`, input); else sessionStorage.removeItem(`${storageKey}:draft`); } catch { /* Storage is optional. */ } }, [input, storageKey]);
  useEffect(() => { bottomRef.current?.scrollIntoView({ block: 'end', behavior: 'auto' }); }, [messages]);

  useEffect(() => {
    if (running || loading || !sessionId || !messages.some((message) => message.status === 'streaming')) return;
    const timer = setTimeout(() => setReload((value) => value + 1), 5000);
    return () => clearTimeout(timer);
  }, [messages, running, loading, sessionId]);

  const send = async () => {
    const text = input.trim();
    if (!text || running || loading || error && !sessionId) return;
    const task = !review && chatTaskFor(text);
    if (task) { onTask(task); setInput(''); return; }
    if (!isLoggedIn) { setNeedsLogin(true); return; }
    if (invalidJobContext) { setError('请先选择有效的岗位画像，或清除当前岗位后再发送。'); return; }
    const assistantId = crypto.randomUUID();
    const requestScope = jobScopeKey(jobContext);
    const requestId = pending.current?.text === text && pending.current.scope === requestScope ? pending.current.id : crypto.randomUUID();
    pending.current = { id: requestId, text, scope: requestScope };
    setMessages((current) => [...current.filter((item) => item.requestId !== requestId), { id: crypto.randomUUID(), role: 'user', content: text, status: 'done', requestId, review, jobScope: jobContext }, { id: assistantId, review, role: 'assistant', content: '', status: 'streaming', requestId }]);
    setInput(''); setError(''); setRunning(true);
    const controller = new AbortController(); abortRef.current = controller;
    try {
      let id = sessionId;
      if (!id) {
        const created = await aiApi.createConversation(resume?.id);
        id = created.data.id;
        if (controller.signal.aborted) return;
        setSessionId(id); setSessions((items) => [created.data, ...items]);
      }
      const content = await aiApi.chatStream({ requestId, text, review, ...jobContext }, {
        onDelta: (delta) => { if (!controller.signal.aborted) setMessages((current) => current.map((item) => item.id === assistantId ? { ...item, content: item.content + delta } : item)); },
      }, controller.signal, '/ai/workbench/sessions/' + encodeURIComponent(id) + '/messages/stream');
      pending.current = null;
      if (!controller.signal.aborted) setMessages((current) => current.map((item) => item.id === assistantId ? { ...item, content, status: 'done' } : item));
    } catch (cause) {
      const stopped = controller.signal.aborted;
      setMessages((current) => current.map((item) => item.id === assistantId ? { ...item, status: stopped ? 'stopped' : 'failed' } : item));
      if (!stopped && review) {
        try { await aiApi.getConversation(conversationId, review); } catch { onUnavailable?.(); }
      }
      if (!stopped) { setError(getApiErrorMessage(cause, '对话未完成，请检查模型连接后重试')); setInput(text); }
    } finally { if (abortRef.current === controller) { abortRef.current = null; setRunning(false); } }
  };

  const empty = messages.length === 0 && !taskPanel && !review;
  return <div className={`chat-layout flex h-full min-h-0 flex-col ${empty ? 'overflow-y-auto' : ''}`}>
    {isLoggedIn && !review && <div className="flex shrink-0 items-center gap-3 border-b border-border px-5 py-2 text-xs">
      <select aria-label="会话历史" disabled={running || loading} value={sessionId || ''} className="min-w-0 flex-1 bg-surface text-ink" onChange={(event) => setParams((current) => { const next = new URLSearchParams(current); next.set('chat', event.target.value); return next; })}><option value="" disabled>{loading ? '正在加载会话…' : '新对话'}</option>{sessions.map((session) => <option key={session.id} value={session.id}>{session.title}</option>)}</select>
      <CrudButton disabled={running || loading} onClick={() => setReload((value) => value + 1)}>刷新会话</CrudButton>
      {sessionId && <CrudButton disabled={running || loading} onClick={() => { if (!window.confirm('删除这段会话及其记忆？')) return; void aiApi.deleteConversation(sessionId).then(() => { setParams((current) => { const next = new URLSearchParams(current); next.delete('chat'); return next; }); setReload((value) => value + 1); }).catch((cause) => setError(getApiErrorMessage(cause, '删除失败'))); }}>删除</CrudButton>}
    </div>}
    <div className={empty ? 'mt-auto shrink-0 pb-7 pt-8' : 'min-h-0 flex-1 overflow-y-auto py-8'} aria-label="Agent 对话">
      {empty ? <div className="chat-column flex flex-col items-center text-center">
        <span className="mb-5 flex h-10 w-10 items-center justify-center rounded-xl bg-brand-soft text-brand"><MessageSquare size={21} strokeWidth={1.5}/></span>
        <h1 className="text-[clamp(24px,3cqi,40px)] font-semibold leading-snug tracking-tight">{resume ? '一起打磨这份简历。' : '今天，想从哪里开始？'}</h1>
        <p className="mt-3 text-sm leading-7 text-muted 2xl:text-base">{resume ? '聊聊你的修改目标，或添加工具查看简历、岗位和评估。' : '聊聊求职准备与新的想法。选择一份简历，进入它的工作区。'}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-2"><button onClick={() => setInput(resume ? '帮我检查这份简历的表达，指出最值得改进的地方，不要新增事实。' : '帮我梳理下一阶段的求职准备计划。')} className="suggestion-chip"><MessageSquare size={14}/>{resume ? '检查简历表达' : '梳理求职计划'}</button><button onClick={() => onOpenTool('jd')} className="suggestion-chip"><FileSearch size={14}/>整理目标岗位</button></div>
      </div> : <div className="chat-column space-y-8 [overflow-wrap:anywhere] md:space-y-9">{messages.map((message) => <article key={message.id} className="flex gap-3 md:gap-4"><span className={`mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${message.role === 'assistant' ? 'bg-ink text-surface' : 'bg-surface-muted text-muted'}`}>{message.role === 'assistant' ? <MessageSquare size={15}/> : <UserRound size={15}/>}</span><div className="min-w-0 flex-1 text-sm leading-7"><p className="mb-1 text-xs font-medium text-muted">{message.review?.mode === 'retry' ? (message.role === 'user' ? '你的重答' : '对比反馈') : message.role === 'user' ? '你' : 'AI 简历助手'}</p>{message.content ? <MarkdownContent content={message.content}/> : message.status === 'streaming' ? <span className="animate-pulse text-subtle">正在思考…</span> : null}{message.status === 'stopped' && <p className="mt-2 text-xs text-subtle">已停止接收，服务端可能继续生成，请刷新会话查看</p>}{message.status === 'failed' && <p className="mt-2 text-xs text-danger">这次回复未完成{message.review?.mode === review?.mode && message.id === messages[messages.length - 1]?.id && <button className="ml-3 underline" onClick={() => { const original = messages.find((item) => item.role === 'user' && item.requestId === message.requestId); if (original && message.requestId) { pending.current = { id: message.requestId, text: original.content, scope: jobScopeKey(original.jobScope) }; setInput(original.content); } }}>重试这条消息</button>}</p>}</div></article>)}</div>}
      {taskPanel}
      {!empty && <div ref={bottomRef}/>}
    </div>
    <div className={`chat-column shrink-0 pb-5 sm:pb-8 ${empty ? 'mb-auto' : ''}`}>
      {review ? <p className="mb-3 text-xs text-muted">{review.mode === 'retry' ? '独立重答后将与原回答对比，原成绩不变。' : '讨论仅引用本题和同题历史。'}</p> : <div className={`mb-3 flex flex-wrap gap-2 ${empty ? 'justify-center' : ''}`}>
        <button type="button" className="suggestion-chip" onClick={() => onTask('jd')}>添加 JD</button>
        <button type="button" className="suggestion-chip" onClick={() => onTask('ats')}>检查简历结构</button>
        <button type="button" className="suggestion-chip" onClick={() => onTask('match')}>岗位匹配</button>
      </div>}
      {needsLogin && <div role="status" className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-canvas px-4 py-3 text-xs"><span className="text-muted">连接账号和模型后，即可开始真实对话。你的输入已保留。</span><button className="inline-flex items-center gap-1.5 font-medium text-brand" onClick={() => navigate('/auth/login', { state: { from: window.location.pathname + window.location.search } })}><LogIn size={14}/>登录并连接</button></div>}
      {error && <p role="alert" className="mb-2 text-xs text-danger">{error} <button type="button" onClick={() => setReload((value) => value + 1)}>重新加载</button></p>}
      <form onSubmit={(event) => { event.preventDefault(); void send(); }} className="composer-box">
        <textarea disabled={loading} aria-label="向 Agent 发送消息" placeholder={review ? (review.mode === 'retry' ? '在这里写下新的回答…' : '想讨论这道题的哪个部分？') : resume ? '描述你想调整的地方…' : '聊聊你的想法，或选择一份简历…'} value={input} onChange={(event) => setInput(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(); } }} rows={2} className="w-full resize-none bg-transparent px-1 pt-1 text-sm leading-6 outline-none placeholder:text-subtle"/>
        <div className="mt-3 flex items-center justify-between gap-3"><span className="truncate text-[11px] text-subtle">{review ? '面试复盘' : resume ? `当前简历 · ${resume.title}` : '通用对话'}<span className="hidden sm:inline"> · {isLoggedIn ? '会话保存到账号' : '输入保留在本机'}</span></span>{running ? <button type="button" aria-label="停止接收回复" onClick={() => abortRef.current?.abort()} className="composer-send"><Square size={13} fill="currentColor"/></button> : <button type="submit" aria-label="发送消息" disabled={!input.trim() || loading || Boolean(error && !sessionId)} className="composer-send"><ArrowUp size={18}/></button>}</div>
      </form><p className="mt-2 text-center text-[10px] text-subtle">AI 可能出错。重要经历与修改内容，请核对后使用。</p>
    </div>
  </div>;
}
