import AppTooltip from '@/components/common/AppTooltip';
import { useEffect, useState, type ReactNode } from 'react';
import { Drawer } from '@mantine/core';
import Brand from '@/components/common/Brand';
import { LogIn, LogOut, Mail, Menu, PanelLeftClose, PanelLeftOpen, Settings, UserRound, X } from 'lucide-react';
import { primaryItems } from './navigation';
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
  const go = (path: string) => { setMobileOpen(false); navigate(path); };
  const toggle = () => setCollapsed((value) => { localStorage.setItem('resume-pilot:sidebar-collapsed', String(!value)); return !value; });

  const navigation = (compact: boolean) => <div className="flex h-full flex-col overflow-y-auto gap-1 p-3 md:gap-1.5 md:p-3.5">
    <div className={`mb-1 flex h-10 items-center ${compact ? 'justify-center' : 'justify-between px-1'}`}>
      <Link to="/" aria-label="AI 简历助手展示页" className="flex min-w-0 items-center gap-2.5 text-ink"><Brand compact={compact}/></Link>
      {!compact && <AppTooltip label="收起导航"><button type="button" aria-label="收起导航" onClick={toggle} className="sidebar-toggle hidden rounded-md p-1.5 text-subtle hover:bg-surface-muted md:block"><PanelLeftClose size={17}/></button></AppTooltip>}
    </div>
    {compact && <AppTooltip label="展开导航"><button type="button" aria-label="展开导航" onClick={toggle} className="mb-3 flex h-9 items-center justify-center rounded-lg text-muted hover:bg-surface-muted"><PanelLeftOpen size={18}/></button></AppTooltip>}
    <div className="my-1 border-t border-border" />
    {primaryItems.map(({ label, path, icon: Icon }) => {
      const active = matches(path) || (path === '/resumes' && matches('/resume') && !isLegacyInterview)
        || (path === '/interviews' && isLegacyInterview);
      return (
      <AppTooltip key={path} label={label} disabled={!compact}>
        <button type="button" aria-label={label} aria-current={active ? 'page' : undefined} onClick={() => go(path)} className={`shell-nav-item ${active ? 'is-active' : ''} ${compact ? 'justify-center px-0' : 'px-3'}`}>
          <Icon size={18} strokeWidth={1.8}/>{!compact && <span>{label}</span>}
        </button>
      </AppTooltip>
      );
    })}
    <div className="flex-1" />
    <div className={`flex flex-col gap-1 pb-1 ${compact ? 'items-center' : 'items-start'}`}>
      <SidebarAction label="联系作者" onClick={() => notification.info('联系作者的方式尚未配置')}><Mail size={17}/></SidebarAction>
      <SidebarAction label="设置" active={matches('/settings')} onClick={() => go('/settings')}><Settings size={17}/></SidebarAction>
    </div>
    <div className={`flex items-center gap-1 border-t border-border pt-3 ${compact ? 'flex-col' : ''}`}>
      <SidebarAction label="个人中心" active={matches('/profile')} onClick={() => go('/profile')} avatar>
        <UserRound size={17}/>
      </SidebarAction>
      <AppTooltip label={isLoggedIn ? '退出登录' : '登录'} disabled={!compact}>
        <button type="button" onClick={isLoggedIn ? onLogout : onLogin} aria-label={isLoggedIn ? '退出登录' : '登录'}
          className="flex h-9 min-w-9 items-center justify-center rounded-lg px-2 text-xs hover:bg-surface-muted">
          {compact ? (isLoggedIn ? <LogOut size={17}/> : <LogIn size={17}/>) : isLoggedIn ? '退出登录' : '登录'}
        </button>
      </AppTooltip>
    </div>
  </div>;

  return <div className="app-frame flex h-dvh overflow-hidden bg-surface text-ink">
    <aside aria-label="主导航" className={`hidden shrink-0 app-sidebar border-r border-border transition-[width] duration-200 motion-reduce:transition-none md:block ${collapsed ? 'w-[72px]' : 'w-[224px]'}`}>{navigation(collapsed)}</aside>
    <Drawer.Root opened={mobileOpen} onClose={() => setMobileOpen(false)} size={264} padding={0}><Drawer.Overlay/><Drawer.Content aria-label="主导航"><Drawer.Body><button aria-label="关闭导航" onClick={() => setMobileOpen(false)} className="absolute right-3 top-3 z-10 rounded-md p-2 text-muted"><X size={18}/></button><div className="h-dvh">{navigation(false)}</div></Drawer.Body></Drawer.Content></Drawer.Root>
    <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
      <div className="flex h-12 shrink-0 items-center gap-3 border-b border-border px-4 md:hidden"><button type="button" aria-label="打开导航" onClick={() => setMobileOpen(true)} className="rounded-md p-1.5 text-muted"><Menu size={20}/></button><Brand/></div>
      <main id="app-content" className="relative min-h-0 flex-1 overflow-auto">{children}</main>
    </div>
  </div>;
}

function SidebarAction({ label, active, avatar, children, onClick }: {
  label: string; active?: boolean; avatar?: boolean; children: ReactNode; onClick: () => void;
}) {
  return <AppTooltip label={label}>
    <button type="button" aria-label={label} aria-current={active ? 'page' : undefined} onClick={onClick}
      className={`flex h-9 w-9 shrink-0 items-center justify-center hover:bg-surface-muted ${avatar ? 'rounded-full border border-border-strong' : 'rounded-lg'} ${active ? 'bg-brand-soft text-brand' : avatar ? 'text-muted' : 'text-subtle hover:text-ink'}`}>
      {children}
    </button>
  </AppTooltip>;
}
