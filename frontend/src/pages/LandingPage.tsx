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
    <section className="mx-auto grid max-w-[1320px] gap-10 border-t border-border px-6 py-16 sm:grid-cols-3 lg:px-12 lg:py-20">{features.map(({ icon: Icon, title, text }, index) => <motion.div key={title} initial={{ opacity: 0, y: 18 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ duration: 0.5, delay: index * 0.1 }}><Icon size={23} strokeWidth={1.5} className="mb-5 text-brand"/><h2 className="text-base font-semibold">{title}</h2><p className="mt-3 max-w-xs text-sm leading-7 text-muted">{text}</p></motion.div>)}</section>
    <footer className="mx-auto flex max-w-[1320px] flex-wrap items-center justify-between gap-4 border-t border-border px-6 py-7 text-[11px] text-subtle lg:px-12"><span>Resume Pilot · 为真实经历找到表达</span><button onClick={startAsGuest} className="inline-flex items-center gap-2 text-muted hover:text-ink">打开我的简历<ArrowRight size={13}/></button></footer>
  </main></MotionConfig>;
}
