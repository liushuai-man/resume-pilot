import { Avatar } from '@mantine/core';
import { BrainCircuit, History, LayoutDashboard, ShieldCheck } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useUserStore } from '@/store/useUserStore';
import { formatDateTime } from '@/utils/format';

interface Props { joinedAt?: string; }
export default function ProfileSidebar({ joinedAt }: Props) {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, isLoggedIn } = useUserStore();
  const items = [
    { label: '个人概览', path: '/profile', icon: LayoutDashboard, active: location.pathname === '/profile' },
    { label: '能力画像', path: '/profile/insights', icon: BrainCircuit, active: location.pathname.startsWith('/profile/insights') },
    { label: '面试记录', path: '/profile/interviews', icon: History, active: location.pathname.startsWith('/profile/interviews') || location.pathname.startsWith('/interviews/results/') },
  ];
  return <aside className="w-full shrink-0 self-stretch md:w-52">
    <div className="flex items-center gap-3 border-b border-border pb-5"><Avatar size={42} src={user?.github_avatar || undefined} color="gray">{user?.github_login?.charAt(0) || 'G'}</Avatar><div className="min-w-0"><p className="truncate text-sm font-semibold">{user?.github_login || '游客工作区'}</p><p className="mt-1 flex items-center gap-1.5 text-xs text-muted"><ShieldCheck size={12}/>{isLoggedIn ? 'GitHub 账号已连接' : '成果保存在当前设备'}</p>{joinedAt && <p className="mt-1 text-xs text-subtle">加入于 {formatDateTime(joinedAt)}</p>}</div></div>
    <nav className="mt-4 flex gap-1 overflow-x-auto md:flex-col" aria-label="个人中心导航">{items.map(({ label, path, icon: Icon, active }) => <button key={path} onClick={() => navigate(path)} className={`flex shrink-0 items-center gap-2.5 whitespace-nowrap rounded-lg px-3 py-2.5 text-sm transition ${active ? 'bg-surface-muted font-medium text-ink' : 'text-muted hover:bg-surface-muted'}`}><Icon size={16}/>{label}</button>)}</nav>
  </aside>;
}
