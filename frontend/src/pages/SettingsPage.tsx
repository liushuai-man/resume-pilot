import { Button, SegmentedControl } from '@mantine/core';
import { Cpu, ExternalLink, Moon, Palette, Sun } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTheme } from '@/theme/ThemeProvider';
import { useUserStore } from '@/store/useUserStore';
import ProfileModelsPage from './ProfileModelsPage';

export default function SettingsPage() {
  const [params, setParams] = useSearchParams();
  const { colorScheme, toggleColorScheme } = useTheme();
  const { isLoggedIn } = useUserStore();
  const navigate = useNavigate();
  const tab = params.get('tab') === 'models' ? 'models' : 'appearance';
  return <div className="mx-auto w-full max-w-4xl px-5 py-8 sm:px-10 sm:py-12">
    <p className="text-xs font-medium text-subtle">偏好设置</p><h1 className="mt-2 text-2xl font-semibold tracking-tight">设置</h1>
    <div className="my-8"><SegmentedControl value={tab} onChange={(value) => setParams({ tab: value })} data={[{ value: 'appearance', label: '外观' }, { value: 'models', label: 'AI 模型' }]}/></div>
    {tab === 'appearance' ? <section className="border-t border-border pt-6"><div className="flex items-start gap-3"><Palette size={20} className="mt-1 text-muted"/><div><h2 className="font-medium">界面外观</h2><p className="mt-1 text-sm text-muted">中性色界面，绿色强调重要操作。</p></div></div><div className="mt-6 grid max-w-lg grid-cols-2 gap-4">{(['light', 'dark'] as const).map((scheme) => <button key={scheme} aria-pressed={colorScheme === scheme} onClick={() => { if (colorScheme !== scheme) toggleColorScheme(); }} className={`flex items-center gap-3 rounded-xl border px-5 py-6 text-sm transition ${colorScheme === scheme ? 'border-brand bg-brand-soft text-brand' : 'border-border hover:bg-surface-muted'}`}>{scheme === 'light' ? <Sun size={20}/> : <Moon size={20}/>}{scheme === 'light' ? '浅色' : '深色'}</button>)}</div></section>
      : isLoggedIn ? <ProfileModelsPage/> : <section className="border-t border-border py-8"><Cpu size={25} className="text-muted"/><h2 className="mt-4 font-medium">连接你自己的 AI 模型</h2><p className="my-3 max-w-md text-sm leading-6 text-muted">登录后可管理聊天与向量模型。密钥不会在工作台或悬停摘要中显示。</p><Button color="teal" rightSection={<ExternalLink size={14}/>} onClick={() => navigate('/auth/login', { state: { from: '/settings?tab=models' } })}>登录后配置</Button></section>}
  </div>;
}
