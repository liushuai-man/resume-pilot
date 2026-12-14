import axios from 'axios';
import { useEffect, useState } from 'react';
import { motion, MotionConfig } from 'motion/react';
import { useNavigate } from 'react-router-dom';
import { ArrowDown, ArrowRight, ArrowUpRight, Check, FileText, LayoutDashboard, MessageSquare, Plus, ScanText, Settings, UserRound, UserRoundSearch } from 'lucide-react';
import { getCurrentUser } from '@/api/auth.api';
import { useUserStore } from '@/store/useUserStore';

const features = [
  { icon: FileText, title: '你的简历，你来掌握', text: '手动编辑与字段 AI 润色，配合实时排版预览。' },
  { icon: ScanText, title: '围绕目标岗位准备', text: '整理 JD、确认岗位画像，检查结构、内容与匹配度。' },
  { icon: UserRoundSearch, title: '把经历讲清楚', text: '带着简历进入模拟面试，复盘问答与练习报告。' },
];
const demoTools = [
  { label: '简历预览', icon: FileText, title: '产品经理 · 求职简历', subtitle: '经历与成果，放在一起看。' },
  { label: 'JD 与岗位', icon: ScanText, title: '目标岗位 · 产品经理', subtitle: '从岗位职责，到具体能力。' },
  { label: '模拟面试', icon: UserRoundSearch, title: '介绍一个你主导的项目', subtitle: '说清背景、行动与结果。' },
];

export default function LandingPage() {
  const navigate = useNavigate();
  const { setUser, clearUser, enterGuestMode } = useUserStore();
  const [isCheckingSession, setIsCheckingSession] = useState(true);
  const [demo, setDemo] = useState(0);
  useEffect(() => {
    let active = true;

    const checkSession = async () => {
      try {
        const response = await getCurrentUser();
        if (!active) return;

        if (response.code === 200 && response.data) {
          setUser(response.data);
          navigate('/resumes', { replace: true });
          return;
        }
      } catch (error) {
        if (!active) return;
        if (axios.isAxiosError(error) && error.response?.status === 401) {
          clearUser();
        }
      }

      if (active) setIsCheckingSession(false);
    };

    void checkSession();
    return () => {
      active = false;
    };
  }, [clearUser, navigate, setUser]);


  if (isCheckingSession) return <main className="h-dvh bg-canvas" aria-label="正在检查登录状态"/>;
  const startAsGuest = () => { enterGuestMode(); navigate('/resumes'); };
  return <MotionConfig reducedMotion="user"><main className="h-dvh overflow-y-auto bg-canvas text-ink">
    <nav className="mx-auto flex h-20 max-w-[1320px] items-center justify-between px-6 lg:px-12" aria-label="产品导航">
      <a href="#" className="flex items-center gap-2.5 text-[16px] font-semibold tracking-tight"><FileText size={24} strokeWidth={1.6}/>Resume Pilot</a>
      <div className="flex items-center gap-5 text-xs"><a href="#workspace" className="hidden text-muted hover:text-ink sm:block">工作方式</a><button onClick={() => navigate('/auth/login')} className="tool-button">登录<ArrowUpRight size={13}/></button></div>
    </nav>
    <section className="mx-auto max-w-[1320px] px-6 pb-20 pt-12 lg:px-12 lg:pt-20">
      <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.65 }} className="mx-auto max-w-3xl text-center">
        <p className="mb-6 inline-flex items-center gap-2 text-xs font-medium text-muted"><span className="h-1.5 w-1.5 rounded-full bg-brand"/>给每一份经历，一个更好的表达</p>
        <h1 className="text-[38px] font-semibold leading-[1.3] tracking-[-0.035em] sm:text-[56px] lg:text-[64px]">把求职证据，<br/>变成下一步的底气。</h1>
        <p className="mx-auto mt-6 max-w-lg text-sm leading-7 text-muted sm:text-base sm:leading-8">从一份简历出发，在同一个工作台里对话、分析岗位、准备面试。</p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3"><button onClick={startAsGuest} className="inline-flex items-center gap-3 rounded-xl bg-brand px-6 py-3.5 text-sm font-medium text-brand-contrast transition-colors hover:bg-brand-hover">不登录，直接使用<ArrowRight size={16}/></button><button onClick={() => navigate('/auth/login')} className="inline-flex items-center gap-2 rounded-xl border border-border px-5 py-3.5 text-sm hover:bg-surface">登录并同步<ArrowUpRight size={15}/></button></div>
        <p className="mt-4 text-[11px] text-subtle">先在本机整理简历，连接账号后使用 AI。</p>
      </motion.div>
      <motion.div id="workspace" initial={{ opacity: 0, y: 48 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: 0.1 }} transition={{ duration: 0.8, delay: 0.15 }} className="mt-14 overflow-hidden rounded-2xl border border-border bg-surface shadow-[0_24px_80px_-32px_rgb(var(--color-shadow)/0.18)] sm:mt-20">
        <div className="flex h-10 items-center justify-between border-b border-border bg-canvas px-4 text-[10px] text-subtle"><span className="flex gap-1.5" aria-hidden="true">{[1, 2, 3].map((dot) => <span key={dot} className="h-2 w-2 rounded-full border border-border-strong"/>)}</span><span>工作台 · 界面示意</span><ArrowDown size={12}/></div>
        <div className="flex min-h-[400px] sm:min-h-[460px]">
          <div className="hidden w-44 shrink-0 flex-col border-r border-border bg-canvas p-4 md:flex"><span className="mb-9 flex items-center gap-2 text-xs font-semibold"><FileText size={17}/>Resume Pilot</span><span className="mb-2 flex items-center gap-2 px-2 py-2 text-xs text-muted"><FileText size={14}/>首页</span><span className="flex items-center gap-2 rounded-lg bg-surface-muted px-2 py-2 text-xs font-medium"><LayoutDashboard size={14}/>工作台</span><div className="flex-1"/><span className="flex items-center gap-2 px-2 py-2 text-xs text-muted"><UserRound size={14}/>个人中心</span><span className="flex items-center gap-2 px-2 py-2 text-xs text-muted"><Settings size={14}/>设置</span></div>
          <div className="flex min-w-0 flex-1 flex-col"><div className="flex h-12 items-center justify-between border-b border-border px-5 text-xs"><span className="flex items-center gap-2"><FileText size={13}/>我的求职简历</span><span className="text-muted">工作区</span></div><div className="flex min-h-0 flex-1 flex-col px-6 py-7 sm:px-9"><div className="my-auto max-w-md py-6"><MessageSquare size={23} strokeWidth={1.5} className="mb-5"/><h2 className="text-xl font-semibold sm:text-2xl">一起打磨这份简历。</h2><p className="mt-3 text-xs leading-6 text-muted">经历、岗位和下一场面试，都从这里开始。</p><div className="mt-5 flex flex-wrap gap-2">{demoTools.map(({ label, icon: Icon }, index) => <button key={label} onClick={() => setDemo(index)} aria-pressed={demo === index} className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-[11px] ${demo === index ? 'border-border-strong bg-surface-muted text-ink' : 'border-border text-muted'}`}><Icon size={13}/>{label}</button>)}</div></div><div className="mt-5 flex items-center justify-between rounded-xl border border-border px-4 py-3 text-xs text-subtle"><span>描述你想调整的地方…</span><Plus size={14}/></div></div></div>
          <div className="hidden w-[38%] border-l border-border bg-canvas p-6 lg:block"><motion.div key={demo} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }} className="h-full rounded-lg border border-border bg-surface p-7"><p className="text-[10px] text-muted">{demoTools[demo].label}</p><h3 className="mt-5 text-base font-semibold">{demoTools[demo].title}</h3><p className="mt-2 text-[11px] leading-6 text-muted">{demoTools[demo].subtitle}</p><div className="mt-8 space-y-5">{(demo === 0 ? ['项目经历', '工作经历', '技能与方法'] : demo === 1 ? ['核心职责', '必备能力', '岗位关键词'] : ['项目背景', '你的关键行动', '结果与复盘']).map((label, index) => <div key={label}><p className="flex items-center gap-2 text-[11px] font-medium">{demo === 1 && <Check size={12} className="text-brand"/>}{label}</p><div className="mt-2 h-1 rounded bg-surface-muted"/><div className="mt-2 h-1 rounded bg-surface-muted" style={{ width: `${85 - index * 12}%` }}/></div>)}</div></motion.div></div>
        </div>
      </motion.div>
    </section>
    <section className="mx-auto max-w-[1320px] border-t border-border px-6 py-16 lg:px-12 lg:py-24" aria-labelledby="journey-title">
      <div className="mb-10 flex flex-wrap items-end justify-between gap-4"><div><p className="mb-3 text-xs font-medium tracking-[0.15em] text-muted">YOUR JOB SEARCH, CONNECTED</p><h2 id="journey-title" className="text-3xl font-semibold tracking-tight sm:text-4xl">从经历到机会，<br/>每一步都有迹可循。</h2></div><p className="max-w-xs text-sm leading-7 text-muted">把分散的准备工作连接起来，让每一次修改和练习都更有方向。</p></div>
      <div className="grid gap-4 md:grid-cols-3">
        <div className="overflow-hidden rounded-2xl border border-border bg-surface p-6 md:col-span-2 sm:p-8"><span className="text-xs text-muted">简历 × 岗位</span><h3 className="mt-3 text-xl font-semibold">找到经历与岗位的交点</h3><p className="mt-3 text-sm leading-7 text-muted">整理岗位要求，对照已有经历，发现值得进一步表达的内容。</p><div className="mt-8 overflow-x-auto" aria-label="岗位要求与经历的对照示意"><div className="min-w-[360px] rounded-xl border border-border bg-canvas p-4"><div className="grid grid-cols-4 gap-2 text-center text-[10px] text-muted"><span></span><span>项目推进</span><span>沟通协作</span><span>数据分析</span>{['项目经历','工作经历','技能'].map((row, i) => <div key={row} className="contents"><span className="py-2 text-left">{row}</span>{[0,1,2].map(j => <span key={j} className={`rounded-md py-2 ${(i + j) % 3 === 0 ? 'bg-ink text-canvas' : 'bg-surface-muted text-muted'}`}>{(i + j) % 3 === 0 ? '●' : '·'}</span>)}</div>)}</div></div><p className="mt-3 text-[10px] text-subtle">示意：将岗位要求与简历内容放在一起查看</p></div></div>
        <div className="rounded-2xl border border-border bg-surface p-6 sm:p-8"><span className="text-xs text-muted">模拟面试</span><h3 className="mt-3 text-xl font-semibold">让回答更有条理</h3><p className="mt-3 text-sm leading-7 text-muted">从真实经历出发练习，回看问题与回答。</p><div className="mt-8 space-y-3 text-xs"><div className="rounded-xl bg-surface-muted p-4 leading-6">介绍一个你推动解决的难题。</div><div className="ml-6 rounded-xl border border-border p-4 leading-6 text-muted">先说背景，再讲行动与结果。</div><div className="flex items-center gap-2 pt-2 text-muted"><span className="h-2 w-2 rounded-full bg-ink"/>练习 · 回顾 · 改进</div></div></div>
      </div>
    </section>
    <section className="mx-auto grid max-w-[1320px] gap-10 border-t border-border px-6 py-16 sm:grid-cols-3 lg:px-12 lg:py-20">{features.map(({ icon: Icon, title, text }, index) => <motion.div key={title} initial={{ opacity: 0, y: 18 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ duration: 0.5, delay: index * 0.1 }}><Icon size={23} strokeWidth={1.5} className="mb-5 text-brand"/><h2 className="text-base font-semibold">{title}</h2><p className="mt-3 max-w-xs text-sm leading-7 text-muted">{text}</p></motion.div>)}</section>
    <section className="mx-auto max-w-[1320px] border-t border-border px-6 py-16 lg:px-12 lg:py-24" aria-labelledby="process-title">
      <div className="grid gap-8 md:grid-cols-[1fr_2fr]"><div><p className="text-xs tracking-[0.15em] text-muted">FROM DRAFT TO INTERVIEW</p><h2 id="process-title" className="mt-4 text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">准备求职，<br/>不必从空白开始。</h2><p className="mt-5 max-w-xs text-sm leading-7 text-muted">从整理经历到开口练习，每个环节都可以按自己的节奏推进。</p><button onClick={startAsGuest} className="mt-6 inline-flex items-center gap-2 text-sm font-medium underline underline-offset-4">开始整理简历<ArrowRight size={15}/></button></div>
      <div className="grid gap-4 sm:grid-cols-2"><article className="rounded-2xl border border-border bg-surface p-6"><div className="flex items-center justify-between text-xs text-muted"><FileText size={19}/><span>简历编辑</span></div><div className="mt-7 rounded-lg border border-border bg-canvas p-4"><div className="h-2 w-20 rounded bg-ink/80"/><div className="mt-4 h-1 w-full rounded bg-border-strong"/><div className="mt-2 h-1 w-4/5 rounded bg-border-strong"/><div className="mt-5 flex gap-2"><span className="rounded bg-surface-muted px-2 py-1 text-[10px] text-muted">项目经历</span><span className="rounded bg-surface-muted px-2 py-1 text-[10px] text-muted">工作成果</span></div></div><h3 className="mt-6 font-semibold">把经历整理成简历</h3><p className="mt-2 text-sm leading-6 text-muted">编辑内容、调整排版，随时查看呈现效果。</p></article>
      <article className="rounded-2xl border border-border bg-surface p-6"><div className="flex items-center justify-between text-xs text-muted"><ScanText size={19}/><span>岗位分析</span></div><div className="mt-7 space-y-2 rounded-lg border border-border bg-canvas p-4 text-xs"><div className="flex justify-between"><span>目标岗位</span><span className="text-muted">产品经理</span></div><div className="h-px bg-border"/><div className="flex flex-wrap gap-2 pt-1"><span className="rounded-full border border-border px-2 py-1">需求分析</span><span className="rounded-full border border-border px-2 py-1">跨团队协作</span><span className="rounded-full border border-border px-2 py-1">项目推进</span></div></div><h3 className="mt-6 font-semibold">读懂目标岗位</h3><p className="mt-2 text-sm leading-6 text-muted">梳理职位描述，围绕岗位要求准备材料。</p></article>
      <article className="rounded-2xl border border-border bg-surface p-6"><div className="flex items-center justify-between text-xs text-muted"><MessageSquare size={19}/><span>AI 对话</span></div><div className="mt-7 space-y-2 text-xs"><p className="rounded-lg bg-surface-muted p-3">这段项目经历还能怎么表达？</p><p className="ml-5 rounded-lg border border-border p-3 leading-5 text-muted">可以补充你的具体行动和项目结果。</p></div><h3 className="mt-6 font-semibold">在对话中打磨细节</h3><p className="mt-2 text-sm leading-6 text-muted">针对具体内容提问，逐步完善自己的表达。</p></article>
      <article className="rounded-2xl border border-border bg-surface p-6"><div className="flex items-center justify-between text-xs text-muted"><UserRoundSearch size={19}/><span>面试复盘</span></div><div className="mt-7 space-y-3 rounded-lg border border-border bg-canvas p-4 text-xs">{['问题与回答','关键行动','复盘建议'].map((item, index) => <div key={item} className="flex items-center gap-3"><span className="flex h-6 w-6 items-center justify-center rounded-full border border-border text-muted">{index + 1}</span><span>{item}</span><span className="ml-auto h-1 w-12 rounded bg-border-strong"/></div>)}</div><h3 className="mt-6 font-semibold">练习后回看与改进</h3><p className="mt-2 text-sm leading-6 text-muted">查看练习记录和报告，找到下一次准备的重点。</p></article></div></div>
    </section>
    <section className="mx-auto mb-16 max-w-[1224px] rounded-2xl bg-ink px-8 py-12 text-canvas sm:px-12"><div className="flex flex-wrap items-end justify-between gap-6"><div><p className="text-xs opacity-60">YOUR NEXT STEP</p><h2 className="mt-4 text-3xl font-semibold tracking-tight">从一份简历开始。</h2><p className="mt-3 text-sm opacity-70">把你的经历整理好，为下一次机会做好准备。</p></div><button onClick={startAsGuest} className="inline-flex items-center gap-3 rounded-xl bg-canvas px-5 py-3 text-sm font-medium text-ink">直接体验<ArrowRight size={16}/></button></div></section>
    <footer className="mx-auto flex max-w-[1320px] flex-wrap items-center justify-between gap-4 border-t border-border px-6 py-7 text-[11px] text-subtle lg:px-12"><span>Resume Pilot · 为真实经历找到表达</span><button onClick={startAsGuest} className="inline-flex items-center gap-2 text-muted hover:text-ink">打开我的简历<ArrowRight size={13}/></button></footer>
  </main></MotionConfig>;
}
