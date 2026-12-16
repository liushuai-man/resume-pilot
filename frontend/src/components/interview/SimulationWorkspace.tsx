import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, ChevronUp, History, MessagesSquare } from 'lucide-react';
import { notifications } from '@mantine/notifications';
import { runs, type ActiveRun, type Persona, type Run } from '@/api/interview-run.api';
import { getApiErrorMessage } from '@/utils/api-error';
import CrudButton from '@/components/common/CrudButton';
import InterviewHistoryPage from '@/pages/InterviewHistoryPage';
import PersonaPicker from './PersonaPicker';
import SimulationRoom from './SimulationRoom';

interface Props {
  toolbar: ReactNode;
  userId: string;
  resumeId?: string;
  jobProfileId?: string;
  materialError: string;
  questionCount: string;
  detailed: boolean;
  enabled: boolean;
  initialList: ActiveRun[];
}

export default function SimulationWorkspace(props: Props) {
  const [query] = useSearchParams();
  const navigate = useNavigate();
  const [list, setList] = useState(props.initialList);
  const [items, setItems] = useState<Persona[]>([]);
  const [person, setPerson] = useState<Persona>();
  const [prompt, setPrompt] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [session, setSession] = useState<Run>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const mounted = useRef(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const startKey = useRef({ fingerprint: '', key: '' });
  const storageKey = 'interview-persona:' + props.userId;
  const draftKey = session?.sessionId + '/' + session?.currentQuestion?.id;

  function choose(item: Persona, updated?: Persona[]) {
    if (updated) setItems(updated);
    setPerson(item);
    setPrompt(item.prompt);
    localStorage.setItem(storageKey, item.id);
  }
  useEffect(() => {
    let alive = true;
    mounted.current = true;
    if (props.enabled) runs.personas().then(data => {
      if (alive && data.length) choose(data.find(p => p.id === localStorage.getItem(storageKey)) ?? data[0], data);
    }).catch(e => { if (alive) setError(getApiErrorMessage(e, '面试官库暂不可用')); });
    return () => { alive = false; mounted.current = false; };
  }, [storageKey, props.enabled]);

  function back() {
    setError('');
    setSession(undefined);
    setExpanded(false);
    runs.list().then(setList).catch(e => setError(getApiErrorMessage(e, '无法刷新进行中的场次')));
  }
  function show(data: Run) {
    if (!mounted.current) return;
    if (data.phase === 'completed' && data.resultId) {
      navigate('/interviews/results/' + data.resultId);
    } else if (data.phase === 'closed') {
      notifications.show({ message: '面试已结束，没有有效回答，本场不计分。' });
      back();
    } else setSession(data);
  }
  async function perform(task: () => Promise<Run>) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try { show(await task()); }
    catch (e) {
      setError(getApiErrorMessage(e, '操作失败，请稍后重试'));
      if (session) {
        try { show(await runs.read(session.sessionId)); } catch { /* 保留草稿和原错误 */ }
      }
    } finally { lock.current = false; setBusy(false); }
  }
  function start() {
    if (!person || !props.resumeId) return;
    const count = props.questionCount ? Number(props.questionCount) : undefined;
    if (count !== undefined && (!Number.isInteger(count) || count < 3 || count > 10)) {
      setError('题数请填 3–10 之间的整数，留空则自适应。'); return;
    }
    const input = {
      resumeId: props.resumeId, jobProfileId: props.jobProfileId, questionCount: count,
      practiceTopic: query.get('practice')?.slice(0, 200) || undefined,
      personaRef: { id: person.id, revision: person.revision },
      override: prompt.trim() === person.prompt ? undefined : prompt.trim(),
    };
    const fingerprint = JSON.stringify(input);
    if (startKey.current.fingerprint !== fingerprint) startKey.current = { fingerprint, key: crypto.randomUUID() };
    perform(async () => {
      const data = await runs.start({ ...input, startKey: startKey.current.key });
      startKey.current.fingerprint = '';
      return data;
    });
  }
  if (session) return <SimulationRoom key={session.sessionId} session={session} busy={busy} perform={perform}
    error={error} back={back} draft={drafts[draftKey] ?? ''}
    setDraft={text => setDrafts(previous => ({ ...previous, [draftKey]: text }))}/>;
  return <main className="mx-auto max-w-5xl space-y-6 p-4 text-ink md:p-8">
    <div className="flex items-center justify-between">
      <h1 className="text-2xl font-semibold">模拟面试</h1>
      <button className="tool-button" onClick={() => navigate('/interviews/history')}><History size={15}/>面试记录</button>
    </div>
    {list.length > 0 && <section className="space-y-2">
      <h2 className="text-sm font-semibold">未完成的面试</h2>
      {list.map(row => <div key={row.session_id} className="flex items-center justify-between gap-3 rounded-xl border border-border p-4">
        <div className="min-w-0"><p className="truncate text-sm">{row.session.title}</p><p className="text-xs text-muted">{new Date(row.updated_at).toLocaleString()}</p></div>
        <button className="tool-button" disabled={busy} onClick={() => perform(() => runs.read(row.session_id))}>
          {['generating','failed','ready_to_finish'].includes(row.phase) ? '查看报告进度' : '继续面试'}<ArrowRight size={14}/>
        </button>
      </div>)}
    </section>}
    {props.enabled && <section className="overflow-hidden rounded-2xl border border-border">
      <button aria-expanded={expanded} aria-controls="simulation-setup" className="flex w-full items-center gap-4 bg-brand-soft p-5 text-left text-brand md:p-6"
        onClick={() => setExpanded(!expanded)}>
        <MessagesSquare className="shrink-0" size={28}/>
        <span className="flex-1"><span className="block text-lg font-semibold">实战模拟</span>
          {!expanded && <span className="mt-1 block text-sm">选择一位面试官，完成逐题追问，获得四维评价。</span>}</span>
        {expanded ? <ChevronUp size={20}/> : <span className="flex items-center gap-1 text-sm font-medium">准备面试<ArrowRight size={16}/></span>}
      </button>
      <div className={`grid transition-[grid-template-rows] duration-300 motion-reduce:transition-none ${expanded ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}>
        <div className="min-h-0 overflow-clip" aria-hidden={!expanded}>
        <fieldset id="simulation-setup" disabled={busy || !expanded} className="min-w-0 space-y-5 p-4 md:p-6">
          <div><h2 className="mb-2 text-sm font-semibold">本场材料与题数</h2>{props.toolbar}</div>
          {props.materialError && <p className="text-sm text-danger" role="alert">{props.materialError}</p>}
          {!props.resumeId && <p className="text-sm text-muted">请选择或导入简历。</p>}
          {person && <PersonaPicker items={items} selected={person} prompt={prompt} detailed={props.detailed} onPrompt={setPrompt} onSelect={choose}/>}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
            <p className="text-xs text-muted">文字回答 · {props.questionCount || '自适应 5–10'} 道主问题 · 最多 2 次追问</p>
            <CrudButton loading={busy} disabled={!props.resumeId || !!props.materialError || !person || !prompt.trim()} onClick={start}>开始面试<ArrowRight size={16}/></CrudButton>
          </div>
        </fieldset>
        </div>
      </div>
    </section>}
    {error && <div role="alert" className="text-sm text-danger">{error} <button className="tool-button" onClick={() => window.location.reload()}>刷新</button></div>}
    <section><h2 className="mb-2 text-lg font-semibold">面试记录</h2><InterviewHistoryPage/></section>
  </main>;
}
