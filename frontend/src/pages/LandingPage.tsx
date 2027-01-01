import axios from 'axios';
import { useEffect, useState } from 'react';
import { motion, MotionConfig } from 'motion/react';
import { useNavigate } from 'react-router-dom';
import { Check, FileText, MessageSquare, ScanText, UserRoundSearch } from 'lucide-react';
import Brand from '@/components/common/Brand';
import { getCurrentUser } from '@/api/auth.api';
import { useUserStore } from '@/store/useUserStore';

const features = [
  { icon: FileText, title: '你的简历，你来掌握', text: '手动编辑与字段 AI 润色，配合实时排版预览。' },
  { icon: ScanText, title: '围绕目标岗位准备', text: '整理 JD、确认岗位画像，检查结构、内容与匹配度。' },
  { icon: UserRoundSearch, title: '把经历讲清楚', text: '带着简历进入模拟面试，复盘问答与练习报告。' },
];
const examples = [
  { label: '简历改写', title: '把自己的贡献写清楚', detail: '访谈 12 位新用户，发现注册表单过长。与研发一起将注册流程从 5 步精简到 3 步。', note: '只填写能核实的数据。' },
  { label: '岗位匹配', title: '岗位要求有用户研究经验', detail: '这段经历体现了用户访谈和流程优化。可以补充你如何筛选访谈对象、归纳反馈。', note: '用具体经历回应岗位要求。' },
  { label: '模拟面试', title: '你为什么决定删掉这两步？', detail: '先说用户在哪一步遇到了困难，再讲你如何判断哪些信息可以留到注册后收集。', note: '准备好解释取舍的依据。' },
];

function ResumeExample() {
  const [demo, setDemo] = useState(0);
  const example = examples[demo];
  return <section id="workspace" aria-label="求职准备示例" className="relative isolate mx-auto w-full max-w-lg py-8">
    <div aria-hidden="true" className="absolute inset-0 -z-10 rounded-3xl opacity-40"
      style={{ backgroundImage: 'radial-gradient(rgb(var(--color-brand)) 1px, transparent 1px)', backgroundSize: '16px 16px' }}/>
    <div className="relative ml-2 mr-6 rounded-2xl border border-border bg-surface p-5 shadow-lg sm:p-8">
      <div className="flex items-center gap-3 border-b border-border pb-4 text-sm font-semibold">
        <FileText className="text-brand" size={20}/>产品经理 · 项目经历<span className="ml-auto text-xs font-normal text-subtle">示例</span>
      </div>
      <p className="mt-5 text-xs text-muted">原稿</p>
      <p className="mt-2 text-sm">负责<mark className="bg-brand-soft text-brand">新用户注册流程优化</mark>，提升用户体验。</p>
      <div className="mb-6 mt-5 flex flex-wrap gap-x-4 gap-y-2">
        {examples.map(({ label }, index) => <button key={label} aria-pressed={demo === index} onClick={() => setDemo(index)}
          className="border-b-2 border-transparent py-2 text-xs text-muted aria-pressed:border-brand aria-pressed:text-brand">{label}</button>)}
      </div>
    </div>
    <div aria-live="polite" className="relative -mt-7 ml-6 mr-2 min-h-48 rounded-2xl border border-brand/30 bg-brand-soft p-5 shadow-lg sm:ml-14 sm:p-7">
      <h2 className="font-semibold">{example.title}</h2>
      <p className="mt-3 text-sm leading-7">{example.detail}</p>
      <p className="mt-4 flex items-center gap-2 text-xs text-brand"><Check size={15}/>{example.note}</p>
    </div>
  </section>;
}

export default function LandingPage() {
  const navigate = useNavigate();
  const { setUser, clearUser, enterGuestMode } = useUserStore();
  const [isCheckingSession, setIsCheckingSession] = useState(true);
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
      <a href="#"><Brand/></a>
      <button onClick={() => navigate('/auth/login')} className="tool-button">登录</button>
    </nav>
    <section className="mx-auto grid max-w-[1320px] items-center gap-10 px-6 py-12 lg:grid-cols-2 lg:px-12 lg:py-24">
      <div>
        <h1 className="text-[clamp(32px,4.3vw,64px)] font-semibold leading-[1.3] tracking-tight">写好简历，<br/>也讲好<span className="text-brand">你的经历</span>。</h1>
        <p className="mt-6 max-w-md text-base leading-8 text-muted">从一段项目经历开始，结合目标岗位修改简历，再用模拟面试练习回答追问。</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <button onClick={startAsGuest} className="rounded-xl bg-brand px-5 py-3 text-sm font-medium text-brand-contrast hover:bg-brand-hover">不登录，直接使用</button>
          <button onClick={() => navigate('/auth/login')} className="rounded-xl border border-border px-5 py-3 text-sm hover:bg-surface">登录</button>
        </div>
        <p className="mt-4 text-xs leading-6 text-muted">游客可在本机编辑和导出简历。使用 AI 需登录并连接模型。</p>
      </div>
      <ResumeExample/>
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
      <div className="grid gap-8 md:grid-cols-[1fr_2fr]"><div><p className="text-xs tracking-[0.15em] text-muted">FROM DRAFT TO INTERVIEW</p><h2 id="process-title" className="mt-4 text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">准备求职，<br/>不必从空白开始。</h2><p className="mt-5 max-w-xs text-sm leading-7 text-muted">从整理经历到开口练习，每个环节都可以按自己的节奏推进。</p><button onClick={startAsGuest} className="mt-6 inline-flex items-center gap-2 text-sm font-medium underline underline-offset-4">开始整理简历</button></div>
      <div className="grid gap-4 sm:grid-cols-2"><article className="rounded-2xl border border-border bg-surface p-6"><div className="flex items-center justify-between text-xs text-muted"><FileText size={19}/><span>简历编辑</span></div><div className="mt-7 rounded-lg border border-border bg-canvas p-4"><div className="h-2 w-20 rounded bg-ink/80"/><div className="mt-4 h-1 w-full rounded bg-border-strong"/><div className="mt-2 h-1 w-4/5 rounded bg-border-strong"/><div className="mt-5 flex gap-2"><span className="rounded bg-surface-muted px-2 py-1 text-[10px] text-muted">项目经历</span><span className="rounded bg-surface-muted px-2 py-1 text-[10px] text-muted">工作成果</span></div></div><h3 className="mt-6 font-semibold">把经历整理成简历</h3><p className="mt-2 text-sm leading-6 text-muted">编辑内容、调整排版，随时查看呈现效果。</p></article>
      <article className="rounded-2xl border border-border bg-surface p-6"><div className="flex items-center justify-between text-xs text-muted"><ScanText size={19}/><span>岗位分析</span></div><div className="mt-7 space-y-2 rounded-lg border border-border bg-canvas p-4 text-xs"><div className="flex justify-between"><span>目标岗位</span><span className="text-muted">产品经理</span></div><div className="h-px bg-border"/><div className="flex flex-wrap gap-2 pt-1"><span className="rounded-full border border-border px-2 py-1">需求分析</span><span className="rounded-full border border-border px-2 py-1">跨团队协作</span><span className="rounded-full border border-border px-2 py-1">项目推进</span></div></div><h3 className="mt-6 font-semibold">读懂目标岗位</h3><p className="mt-2 text-sm leading-6 text-muted">梳理职位描述，围绕岗位要求准备材料。</p></article>
      <article className="rounded-2xl border border-border bg-surface p-6"><div className="flex items-center justify-between text-xs text-muted"><MessageSquare size={19}/><span>AI 对话</span></div><div className="mt-7 space-y-2 text-xs"><p className="rounded-lg bg-surface-muted p-3">这段项目经历还能怎么表达？</p><p className="ml-5 rounded-lg border border-border p-3 leading-5 text-muted">可以补充你的具体行动和项目结果。</p></div><h3 className="mt-6 font-semibold">在对话中打磨细节</h3><p className="mt-2 text-sm leading-6 text-muted">针对具体内容提问，逐步完善自己的表达。</p></article>
      <article className="rounded-2xl border border-border bg-surface p-6"><div className="flex items-center justify-between text-xs text-muted"><UserRoundSearch size={19}/><span>面试复盘</span></div><div className="mt-7 space-y-3 rounded-lg border border-border bg-canvas p-4 text-xs">{['问题与回答','关键行动','复盘建议'].map((item, index) => <div key={item} className="flex items-center gap-3"><span className="flex h-6 w-6 items-center justify-center rounded-full border border-border text-muted">{index + 1}</span><span>{item}</span><span className="ml-auto h-1 w-12 rounded bg-border-strong"/></div>)}</div><h3 className="mt-6 font-semibold">练习后回看与改进</h3><p className="mt-2 text-sm leading-6 text-muted">查看练习记录和报告，找到下一次准备的重点。</p></article></div></div>
    </section>
    <section className="mx-auto mb-16 max-w-[1224px] rounded-2xl bg-ink px-8 py-12 text-canvas sm:px-12"><div className="flex flex-wrap items-end justify-between gap-6"><div><p className="text-xs opacity-60">YOUR NEXT STEP</p><h2 className="mt-4 text-3xl font-semibold tracking-tight">从一份简历开始。</h2><p className="mt-3 text-sm opacity-70">把你的经历整理好，为下一次机会做好准备。</p></div><button onClick={startAsGuest} className="inline-flex items-center gap-3 rounded-xl bg-canvas px-5 py-3 text-sm font-medium text-ink">直接体验</button></div></section>
    <footer className="mx-auto flex max-w-[1320px] flex-wrap items-center justify-between gap-4 border-t border-border px-6 py-7 text-[11px] text-subtle lg:px-12"><span>AI 简历助手</span><button onClick={startAsGuest} className="inline-flex items-center gap-2 text-muted hover:text-ink">打开我的简历</button></footer>
  </main></MotionConfig>;
}
