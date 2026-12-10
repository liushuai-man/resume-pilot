import { useEffect, useState, type ReactNode } from 'react';
import { Drawer, Tooltip } from '@mantine/core';
import { Briefcase, FileText, History, Home, LogIn, LogOut, Menu, MessageCircle, MessageSquare, PanelLeftClose, PanelLeftOpen, Settings, UserRound, X } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useUserStore } from '@/store/useUserStore';
import { notification } from '@/components/common/Notification';

interface Props { children: ReactNode; onLogin: () => void; onLogout: () => void; }

export default function AppFrame({ children, onLogin, onLogout }: Props) {
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('resume-pilot:sidebar-collapsed') === 'true');
  const [mobileOpen, setMobileOpen] = useState(false);
  const { isLoggedIn } = useUserStore();
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => { setMobileOpen(false); }, [location.pathname]);
  const matches = (path: string) => location.pathname === path || location.pathname.startsWith(path + '/');
  const isLegacyInterview = matches('/resume/interview') || matches('/history');
  const primaryItems = [
    { label: '我的简历', path: '/resumes', icon: Home, active: matches('/resumes') || (matches('/resume') && !isLegacyInterview) },
    { label: '模拟面试', path: '/interviews', icon: History, active: matches('/interviews') || isLegacyInterview },
    { label: '岗位信息', path: '/jobs', icon: Briefcase, active: matches('/jobs') },
    { label: 'Chat', path: '/workbench', icon: MessageSquare, active: matches('/workbench') },
  ];
  const go = (path: string) => { setMobileOpen(false); navigate(path); };
  const toggle = () => setCollapsed((value) => { localStorage.setItem('resume-pilot:sidebar-collapsed', String(!value)); return !value; });

  const navigation = (compact: boolean) => <div className="flex h-full flex-col gap-1 p-3 md:gap-1.5 md:p-3.5">
    <div className={`mb-1 flex h-10 items-center ${compact ? 'justify-center' : 'justify-between px-1'}`}>
      <Link to="/" aria-label="AI 简历助手展示页" className="flex min-w-0 items-center gap-2.5 text-ink"><FileText size={23} strokeWidth={1.7}/>{!compact && <span className="text-[15px] font-semibold tracking-tight">AI 简历助手</span>}</Link>
      {!compact && <button type="button" aria-label="收起导航" onClick={toggle} className="sidebar-toggle hidden rounded-md p-1.5 text-subtle hover:bg-surface-muted md:block"><PanelLeftClose size={17}/></button>}
    </div>
    {compact && <Tooltip label="展开导航" position="right"><button type="button" aria-label="展开导航" onClick={toggle} className="mb-3 flex h-9 items-center justify-center rounded-lg text-muted hover:bg-surface-muted"><PanelLeftOpen size={18}/></button></Tooltip>}
    <div className="my-1 border-t border-border" />
    {primaryItems.map(({ label, path, icon: Icon, active }) => (
      <Tooltip key={path} label={label} disabled={!compact} position="right">
        <button type="button" aria-label={label} aria-current={active ? 'page' : undefined} onClick={() => go(path)} className={`shell-nav-item ${active ? 'is-active' : ''} ${compact ? 'justify-center px-0' : 'px-3'}`}>
          <Icon size={18} strokeWidth={1.8}/>{!compact && <span>{label}</span>}
        </button>
      </Tooltip>
    ))}
    <div className="flex-1" />
    <div className="border-t border-border pt-2">
      <button type="button" aria-label="联系作者" title={compact ? '联系作者' : undefined} onClick={() => notification.info('联系作者的方式尚未配置')} className={`shell-nav-item !min-h-8 !text-xs ${compact ? 'justify-center px-0' : 'px-3'}`}>
        <MessageCircle size={15}/>{!compact && <span>联系作者</span>}
      </button>
      <button type="button" aria-label="设置" title={compact ? '设置' : undefined} aria-current={matches('/settings') ? 'page' : undefined} onClick={() => go('/settings')} className={`shell-nav-item !min-h-8 !text-xs ${matches('/settings') ? 'is-active' : ''} ${compact ? 'justify-center px-0' : 'px-3'}`}>
        <Settings size={15}/>{!compact && <span>设置</span>}
      </button>
    </div>
    <div className="mt-1 border-t border-border pt-2">
      <button type="button" aria-label="个人中心" title={compact ? '个人中心' : undefined} aria-current={matches('/profile') ? 'page' : undefined} onClick={() => go('/profile')} className={`shell-nav-item ${matches('/profile') ? 'is-active' : ''} ${compact ? 'justify-center px-0' : 'px-3'}`}>
        <UserRound size={18}/>{!compact && <span>个人中心</span>}
      </button>
    </div>
    <div className="mt-2 border-t border-border pt-3"><button type="button" onClick={isLoggedIn ? onLogout : onLogin} aria-label={isLoggedIn ? '退出登录' : '登录并同步'} className={`shell-nav-item ${compact ? 'justify-center px-0' : 'px-3'}`}>{isLoggedIn ? <LogOut size={17}/> : <LogIn size={17}/>}{!compact && <span>{isLoggedIn ? '退出登录' : '登录并同步'}</span>}</button></div>
  </div>;

  return <div className="app-frame flex h-dvh overflow-hidden bg-surface text-ink">
    <aside aria-label="主导航" className={`hidden shrink-0 border-r border-border bg-canvas transition-[width] duration-200 motion-reduce:transition-none md:block ${collapsed ? 'w-[72px]' : 'w-[224px]'}`}>{navigation(collapsed)}</aside>
    <Drawer.Root opened={mobileOpen} onClose={() => setMobileOpen(false)} size={264} padding={0}><Drawer.Overlay/><Drawer.Content aria-label="主导航"><Drawer.Body><button aria-label="关闭导航" onClick={() => setMobileOpen(false)} className="absolute right-3 top-3 z-10 rounded-md p-2 text-muted"><X size={18}/></button><div className="h-dvh">{navigation(false)}</div></Drawer.Body></Drawer.Content></Drawer.Root>
    <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
      <div className="flex h-12 shrink-0 items-center gap-3 border-b border-border px-4 md:hidden"><button type="button" aria-label="打开导航" onClick={() => setMobileOpen(true)} className="rounded-md p-1.5 text-muted"><Menu size={20}/></button><span className="text-sm font-medium">AI 简历助手</span></div>
      <main id="app-content" className="relative min-h-0 flex-1 overflow-auto">{children}</main>
    </div>
  </div>;
}
