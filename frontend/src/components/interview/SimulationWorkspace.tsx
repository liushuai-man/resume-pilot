import { guestPersonas, guestSampleProfile, sampleInterview } from '@/utils/guest-samples';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, ChevronUp, History, MessagesSquare, Target } from 'lucide-react';
import { notifications } from '@mantine/notifications';
import { runs, type ActiveRun, type Persona, type Run, type PracticeSummary, type StartInput, type TrainingPlan } from '@/api/interview-run.api';
import { getApiErrorMessage } from '@/utils/api-error';
import CrudButton from '@/components/common/CrudButton';
import InterviewHistoryPage from '@/pages/InterviewHistoryPage';
import PersonaPicker from './PersonaPicker';
import SimulationRoom from './SimulationRoom';
import PracticeRoom, { PracticeReview } from './PracticeRoom';

const phaseLabels: Record<string, string> = {
  paused: '已暂停', awaiting_answer: '等待作答', awaiting_next: '等待下一题',
  awaiting_feedback: '等待反馈', reviewing: '查看反馈', ready_to_finish: '答题结束，待生成报告',
};

interface Props {
  toolbar: ReactNode;
  userId?: string;
  guest: boolean;
  login: () => void;
  resumeId?: string;
  jobProfileId?: string;
  materialError: string;
  questionCount: string;
}

export default function SimulationWorkspace(props: Props) {
  const [query] = useSearchParams();
  const navigate = useNavigate();
  const [list, setList] = useState<ActiveRun[]>([]);
  const unfinished = list.filter(row => !['failed', 'generating'].includes(row.phase));
  const [summaries, setSummaries] = useState<PracticeSummary[]>([]);
  const [reviewId, setReviewId] = useState('');
  const trainingGoal = useLocation().state?.trainingGoal;
  const [goal, setGoal] = useState(typeof trainingGoal === 'string' ? trainingGoal.slice(0, 200) : '');
  const [plan, setPlan] = useState<TrainingPlan>('project');
  const [coachId, setCoachId] = useState('');
  const [personalized, setPersonalized] = useState(false);
  const [training, setTraining] = useState(!!goal);
  const [items, setItems] = useState<Persona[]>([]);
  const coach = items.find(p => p.id === coachId);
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
  const draftKey = session?.sessionId + '/' + session?.currentQuestion?.id + '/' + (session?.practice?.attempts.length ?? 0);

  function choose(item: Persona, updated?: Persona[]) {
    if (updated) setItems(updated);
    setPerson(item);
    setPrompt(item.prompt);
    if (!props.guest) localStorage.setItem(storageKey, item.id);
  }
  useEffect(() => {
    let alive = true;
    mounted.current = true;
    if (props.guest) {
      choose(guestPersonas[0], guestPersonas);
      return;
    }
    runs.list().then(rows => { if (alive) setList(rows ?? []); }).catch(() => { if (alive) setError('无法加载进行中的场次'); });
    runs.summaries().then(rows => { if (alive) setSummaries(rows ?? []); }).catch(() => { if (alive) setError('无法加载训练小结'); });
    runs.personas().then(data => {
      if (alive && data.length) choose(data.find(p => p.id === localStorage.getItem(storageKey)) ?? data[0], data);
    }).catch(e => { if (alive) setError(getApiErrorMessage(e, '面试官库暂不可用')); });
    return () => { alive = false; mounted.current = false; };
  }, [storageKey, props.guest]);

  function back() {
    setError('');
    setReviewId('');
    setTraining(false);
    runs.summaries().then(setSummaries).catch(() => setError('无法刷新训练小结，请刷新页面。'));
    setSession(undefined);
    setExpanded(false);
    runs.list().then(setList).catch(e => setError(getApiErrorMessage(e, '无法刷新进行中的场次')));
  }
  function show(data: Run) {
    if (!mounted.current) return;
    if (data.summaryId) {
      setSession(data);
      setReviewId(data.summaryId);
    } else if (data.phase === 'completed' && data.resultId) {
      navigate('/interviews/results/' + data.resultId);
    } else if (data.phase === 'closed') {
      notifications.show({ message: data.mode === 'coaching' ? '练习已结束，未生成小结。' : '面试已结束，没有有效回答，本场不计分。' });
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
      personalized: !query.get('practice') && personalized,
      practiceTopic: query.get('practice')?.slice(0, 200) || undefined,
      personaRef: { id: person.id, revision: person.revision },
      override: prompt.trim() === person.prompt ? undefined : prompt.trim(),
    };
    open(input);
  }
  function open(input: StartInput) {
    if (props.guest) return props.login();
    const fingerprint = JSON.stringify(input);
    if (startKey.current.fingerprint !== fingerprint) startKey.current = { fingerprint, key: crypto.randomUUID() };
    perform(async () => {
      const data = await runs.start({ ...input, startKey: startKey.current.key });
      startKey.current.fingerprint = '';
      return data;
    });
  }
  if (reviewId) return <PracticeReview id={reviewId} back={back} train={target => { back(); setGoal(target); setTraining(true); }}/>;
  const Room = session?.mode === 'coaching' ? PracticeRoom : SimulationRoom;
  if (session) return <Room key={session.mode === 'coaching' ? draftKey : session.sessionId} session={session} busy={busy} perform={perform}
    error={error} back={back} draft={drafts[draftKey] ?? ''}
    setDraft={text => setDrafts(previous => ({ ...previous, [draftKey]: text }))}/>;
  return <main className="mx-auto max-w-5xl space-y-6 p-4 text-ink md:p-8">
    <div className="flex items-center justify-between">
      <h1 className="text-2xl font-semibold">模拟面试</h1>
      <button className="tool-button" onClick={() => navigate('/interviews/history')}><History size={15}/>面试记录</button>
    </div>
    {props.guest && <p className="rounded-lg bg-brand-soft p-3 text-sm text-brand">游客示例练习 · 材料、反馈和报告仅供演示。登录后可开始真实训练并保存进度。</p>}
    <section className="overflow-hidden rounded-2xl border border-border bg-surface">
      <button aria-expanded={training} aria-controls="practice-setup" className="flex w-full items-center gap-4 p-5 text-left md:p-6"
        disabled={busy} onClick={() => { setTraining(!training); setExpanded(false); }}>
        <Target className="shrink-0 text-brand" size={28}/>
        <span className="flex-1"><span className="block text-lg font-semibold">AI 陪练</span>
          <span className="mt-1 block text-sm text-muted">围绕一个目标练三题，每次回答后都能看反馈、再试一次。</span></span>
        {training ? <ChevronUp size={20}/> : <span className="flex items-center gap-1 text-sm font-medium text-brand">设置目标<ArrowRight size={16}/></span>}
      </button>
      <div className={`grid transition-[grid-template-rows] duration-300 motion-reduce:transition-none ${training ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}>
        <div className="min-h-0 overflow-clip" aria-hidden={!training}>
          <fieldset disabled={busy || !training} id="practice-setup" className="min-w-0 space-y-3 px-5 pb-5 md:px-6">
            {props.guest && <div className="rounded-lg bg-surface-muted p-3 text-sm leading-6">
              <p>示例提问 · 团队交付中你具体负责了什么？</p>
              <p className="text-muted">示例反馈 · 试着把“我们完成联调”改成“我编写回归脚本，将验证时间缩短到半小时”。</p>
            </div>}
            <label className="block text-sm font-medium" htmlFor="training-goal">训练目标</label>
            <input id="training-goal" className="w-full rounded-lg border border-border-strong bg-surface p-3 text-sm focus:border-brand"
              value={goal} onChange={event => setGoal(event.target.value)} maxLength={200} placeholder="例如，讲清楚项目里我做的技术取舍"/>
            <div className="flex flex-wrap gap-2">{['说清个人贡献', '解释技术取舍', '用数据说明结果'].map(label =>
              <button key={label} className="tool-button" onClick={() => setGoal(label)}>{label}</button>)}</div>
            <div className="grid gap-3 text-sm sm:grid-cols-2">
              <label className="min-w-0">训练计划
                <select className="mt-1 w-full rounded-lg border border-border bg-surface p-2" value={plan}
                  onChange={event => setPlan(event.target.value as TrainingPlan)}>
                  <option value="project">个人贡献 → 方案取舍 → 验证结果</option>
                  <option value="decisions">方案取舍 → 资源约束 → 反思改进</option>
                  <option value="outcomes">验证结果 → 应对阻力 → 反思改进</option>
                </select>
              </label>
              <label className="min-w-0">陪练教练
                <select className="mt-1 w-full rounded-lg border border-border bg-surface p-2" value={coach?.id ?? ''}
                  onChange={event => setCoachId(event.target.value)}>
                  <option value="">默认教练</option>
                  {items.map(p => <option key={p.id} value={p.id}>{p.name} · {p.traits}</option>)}
                </select>
              </label>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <p className="text-xs text-muted">无需简历 · 使用默认聊天模型 · 不计入面试成绩</p>
              <CrudButton disabled={!props.guest && !goal.trim()} loading={busy} onClick={() => open({ mode: 'coaching', goal: goal.trim(),
                plan: plan === 'project' ? undefined : plan,
                personaRef: coach && { id: coach.id, revision: coach.revision } })}>开始陪练<ArrowRight size={15}/></CrudButton>
            </div>
          </fieldset>
        </div>
      </div>
    </section>
    <section className="overflow-hidden rounded-2xl border border-border">
      <button aria-expanded={expanded} aria-controls="simulation-setup" className="flex w-full items-center gap-4 bg-brand-soft p-5 text-left text-brand md:p-6"
        disabled={busy} onClick={() => { setExpanded(!expanded); setTraining(false); }}>
        <MessagesSquare className="shrink-0" size={28}/>
        <span className="flex-1"><span className="block text-lg font-semibold">实战模拟</span>
          {!expanded && <span className="mt-1 block text-sm">选择一位面试官，完成逐题追问，获得四维评价。</span>}</span>
        {expanded ? <ChevronUp size={20}/> : <span className="flex items-center gap-1 text-sm font-medium">准备面试<ArrowRight size={16}/></span>}
      </button>
      <div className={`grid transition-[grid-template-rows] duration-300 motion-reduce:transition-none ${expanded ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}>
        <div className="min-h-0 overflow-clip" aria-hidden={!expanded}>
        <fieldset id="simulation-setup" disabled={busy || !expanded} className="min-w-0 space-y-5 p-4 md:p-6">
          <div><h2 className="mb-2 text-sm font-semibold">本场材料与题数</h2>{props.toolbar}</div>
          {props.guest && <details className="rounded-lg bg-surface-muted p-3 text-sm leading-6">
            <summary className="cursor-pointer">示例材料与实战问题</summary>
            <p>简历项目 · 仓储系统上线，负责接口联调与自动化回归。</p>
            <p>岗位要求 · {guestSampleProfile.requiredSkills.map(skill => skill.name).join('、')}</p>
            <p>{person?.name} · {sampleInterview.report?.questions?.[1]?.content}</p>
          </details>}
          {props.materialError && <p className="text-sm text-danger" role="alert">{props.materialError}</p>}
          {!props.resumeId && <p className="text-sm text-muted">请选择或导入简历。</p>}
          {!query.get('practice') && <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={personalized} onChange={event => setPersonalized(event.target.checked)}/>
            <span>本场启用历史个性化<span className="block text-xs text-muted">参考最近两场同岗、同口径实战，优先考察相对薄弱的维度。关闭时出题不读取历史。</span></span>
          </label>}
          {person && <PersonaPicker items={items} selected={person} prompt={prompt} login={props.guest ? props.login : undefined} onPrompt={setPrompt} onSelect={choose}/>}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
            <p className="text-xs text-muted">文字回答 · {props.questionCount || '自适应 5–10'} 道主问题 · 最多 2 次追问</p>
            <CrudButton loading={busy} disabled={!props.resumeId || !!props.materialError || !person || !prompt.trim()} onClick={start}>开始面试<ArrowRight size={16}/></CrudButton>
          </div>
        </fieldset>
        </div>
      </div>
    </section>
    {error && <div role="alert" className="text-sm text-danger">{error} <button className="tool-button" onClick={() => window.location.reload()}>刷新</button></div>}
    {unfinished.length > 0 && <section className="space-y-2">
      <h2 className="text-sm font-semibold">未完成的面试</h2>
      {unfinished.map(row => <div key={row.session_id} className="flex items-center flex-wrap justify-between gap-3 rounded-xl border border-border p-4">
        <div className="min-w-0"><p className="truncate text-sm">{row.session.title}</p><p className="text-sm text-muted">
          {phaseLabels[row.phase] ?? '进行中'}
          {row.answered != null && (row.mode === 'coaching' ? ' · 作答 ' + row.answered + ' 次' : ' · 已答 ' + row.answered + ' 题')}
          {!!row.skipped && ' · 跳过 ' + row.skipped + ' 题'}
        </p>
        {row.mode !== 'coaching' && <p className="break-words text-xs text-muted">
          {row.resumeTitle || '未记录当时的简历'} · {row.targetPosition || '未记录当时的岗位'}
          {row.profileVersion && ' · 画像 V' + row.profileVersion}
        </p>}
        <p className="text-xs text-muted">{new Date(row.updated_at).toLocaleString()}</p></div>
        <button className="tool-button" disabled={busy} onClick={() => perform(() => runs.read(row.session_id))}>
          {row.mode === 'coaching' ? '继续练习' : row.phase === 'ready_to_finish' ? '生成报告' : '继续面试'}<ArrowRight size={14}/>
        </button>
      </div>)}
    </section>}
    {summaries.length > 0 && <section className="space-y-2">
      <h2 className="text-lg font-semibold">训练小结</h2>
      {summaries.map(row => <button key={row.session_id} disabled={busy} onClick={() => setReviewId(row.session_id)}
        className="flex w-full items-center justify-between gap-3 rounded-xl border border-border p-4 text-left hover:bg-surface-muted">
        <span className="min-w-0"><span className="block truncate font-medium">{row.goal}</span>
          <span className="text-xs text-muted">{new Date(row.completed_at).toLocaleDateString()} · {row.summary}</span></span>
        <ArrowRight size={16} className="shrink-0"/>
      </button>)}
    </section>}
    <section className="space-y-3">
      <button className="tool-button" onClick={() => navigate(props.guest ? '/interviews/results/' + sampleInterview.id : '/profile/insights')}>能力画像<ArrowRight size={15}/></button>
      {props.guest && <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{sampleInterview.report?.dimensionScores?.map(item =>
        <div key={item.key} className="rounded-xl border border-border bg-surface p-4 text-sm">{item.label}<strong className="mt-1 block text-xl text-brand">{item.score}</strong></div>)}</div>}
    </section>
    <section><h2 className="mb-2 text-lg font-semibold">面试记录</h2><InterviewHistoryPage/></section>
  </main>;
}
