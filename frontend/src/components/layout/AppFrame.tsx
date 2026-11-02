import { useEffect, useState, type ReactNode } from 'react';
import { Drawer, Popover, Tooltip } from '@mantine/core';
import { ArrowUpRight, FileText, Home, LayoutDashboard, LogIn, LogOut, Menu, PanelLeftClose, PanelLeftOpen, Settings, UserRound, X } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useUserStore } from '@/store/useUserStore';
import { useTheme } from '@/theme/ThemeProvider';

interface Props { children: ReactNode; onLogin: () => void; onLogout: () => void; }

export default function AppFrame({ children, onLogin, onLogout }: Props) {
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('resume-pilot:sidebar-collapsed') === 'true');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const { user, isLoggedIn } = useUserStore();
  const { colorScheme } = useTheme();
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => { setMobileOpen(false); setPreview(null); }, [location.pathname]);
  const workspaceActive = location.pathname.startsWith('/workbench') || location.pathname.startsWith('/jobs') || location.pathname.startsWith('/interviews');
  const go = (path: string) => { setMobileOpen(false); setPreview(null); navigate(path); };
  const toggle = () => setCollapsed((value) => { localStorage.setItem('resume-pilot:sidebar-collapsed', String(!value)); return !value; });

  const navigation = (compact: boolean, mobile = false) => <div className="flex h-full flex-col gap-1 p-3 md:gap-1.5 md:p-3.5">
    <div className={`mb-7 flex h-10 items-center ${compact ? 'justify-center' : 'justify-between px-1'}`}>
      <Link to="/resumes" aria-label="Resume Pilot 首页" className="flex min-w-0 items-center gap-2.5 text-ink"><FileText size={23} strokeWidth={1.7}/>{!compact && <span className="text-[15px] font-semibold tracking-tight">Resume Pilot</span>}</Link>
      {!compact && <button type="button" aria-label="收起导航" onClick={toggle} className="sidebar-toggle hidden rounded-md p-1.5 text-subtle hover:bg-surface-muted md:block"><PanelLeftClose size={17}/></button>}
    </div>
    {compact && <Tooltip label="展开导航" position="right"><button type="button" aria-label="展开导航" onClick={toggle} className="mb-3 flex h-9 items-center justify-center rounded-lg text-muted hover:bg-surface-muted"><PanelLeftOpen size={18}/></button></Tooltip>}
    {[{ label: '首页', path: '/resumes', icon: Home, active: location.pathname.startsWith('/resumes') }, { label: '工作台', path: '/workbench', icon: LayoutDashboard, active: workspaceActive }].map(({ label, path, icon: Icon, active }) => <Tooltip key={path} label={label} disabled={!compact} position="right"><button type="button" aria-label={label} aria-current={active ? 'page' : undefined} onClick={() => go(path)} className={`shell-nav-item ${active ? 'is-active' : ''} ${compact ? 'justify-center px-0' : 'px-3'}`}><Icon size={18} strokeWidth={1.8}/>{!compact && <span>{label}</span>}</button></Tooltip>)}
    <div className="flex-1"/>
    {!compact && <div className="mb-4 px-3 text-[11px] leading-5 text-subtle">{isLoggedIn ? '你的准备，持续积累。' : '游客工作区 · 成果保存在本机'}</div>}
    {[
      { key: 'profile', label: '个人中心', path: '/profile', icon: UserRound, summary: isLoggedIn ? user?.github_login || '已登录账号' : '游客 · 当前设备', detail: isLoggedIn ? '查看个人概览、能力画像和面试记录' : '本机成果可在登录后同步到账号' },
      { key: 'settings', label: '设置', path: '/settings', icon: Settings, summary: colorScheme === 'dark' ? '深色外观' : '浅色外观', detail: '外观、AI 模型与偏好设置' },
    ].map(({ key, label, path, icon: Icon, summary, detail }) => <Popover key={key} opened={!mobile && preview === key} position="right-end" offset={14} shadow="md" withinPortal>
      <Popover.Target><button type="button" aria-label={label} aria-current={location.pathname.startsWith(path) ? 'page' : undefined} title={compact ? label : undefined} onMouseEnter={() => { if (!mobile) setPreview(key); }} onMouseLeave={() => setPreview(null)} onFocus={() => { if (!mobile) setPreview(key); }} onBlur={() => setPreview(null)} onClick={() => go(path)} className={`shell-nav-item ${location.pathname.startsWith(path) ? 'is-active' : ''} ${compact ? 'justify-center px-0' : 'px-3'}`}><Icon size={18} strokeWidth={1.8}/>{!compact && <><span>{label}</span><ArrowUpRight size={13} className="ml-auto text-subtle"/></>}</button></Popover.Target>
      <Popover.Dropdown style={{ pointerEvents: 'none', maxWidth: 260 }}><p className="text-sm font-medium">{summary}</p><p className="mt-1 text-xs text-muted">{detail}</p></Popover.Dropdown>
    </Popover>)}
    <div className="mt-2 border-t border-border pt-3"><button type="button" onClick={isLoggedIn ? onLogout : onLogin} aria-label={isLoggedIn ? '退出登录' : '登录并同步'} className={`shell-nav-item ${compact ? 'justify-center px-0' : 'px-3'}`}>{isLoggedIn ? <LogOut size={17}/> : <LogIn size={17}/>}{!compact && <span>{isLoggedIn ? '退出登录' : '登录并同步'}</span>}</button></div>
  </div>;

  return <div className="app-frame flex h-dvh overflow-hidden bg-surface text-ink">
    <aside aria-label="主导航" className={`hidden shrink-0 border-r border-border bg-canvas transition-[width] duration-200 motion-reduce:transition-none md:block ${collapsed ? 'w-[72px]' : 'w-[224px]'}`}>{navigation(collapsed)}</aside>
    <Drawer.Root opened={mobileOpen} onClose={() => setMobileOpen(false)} size={264} padding={0}><Drawer.Overlay/><Drawer.Content aria-label="主导航"><Drawer.Body><button aria-label="关闭导航" onClick={() => setMobileOpen(false)} className="absolute right-3 top-3 z-10 rounded-md p-2 text-muted"><X size={18}/></button><div className="h-dvh">{navigation(false, true)}</div></Drawer.Body></Drawer.Content></Drawer.Root>
    <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
      <div className="flex h-12 shrink-0 items-center gap-3 border-b border-border px-4 md:hidden"><button type="button" aria-label="打开导航" onClick={() => setMobileOpen(true)} className="rounded-md p-1.5 text-muted"><Menu size={20}/></button><span className="text-sm font-medium">Resume Pilot</span></div>
      <main id="app-content" className="relative min-h-0 flex-1 overflow-auto">{children}</main>
    </div>
  </div>;
}
