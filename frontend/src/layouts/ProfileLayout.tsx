import { Outlet } from 'react-router-dom';
import ProfileSidebar from '@/components/profile/ProfileSidebar';

export default function ProfileLayout() {
  return <div className="mx-auto flex min-h-full w-full max-w-[1440px] flex-col items-stretch gap-5 px-4 py-7 md:flex-row md:px-7"><ProfileSidebar/><div className="min-w-0 flex-1 pb-8"><Outlet/></div></div>;
}
