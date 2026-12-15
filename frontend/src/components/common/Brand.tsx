import logo from '@/assets/logo.svg';

export default function Brand({ compact = false }: { compact?: boolean }) {
  return <span className="inline-flex items-center gap-2.5 text-[15px] font-semibold tracking-tight">
    <img src={logo} width={26} height={26} alt=""/>
    {!compact && 'AI 简历助手'}
  </span>;
}
