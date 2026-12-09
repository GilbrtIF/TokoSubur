import { Outlet, useLocation } from 'react-router-dom';
import Sidebar from './Sidebar';
import MobileHeader from './MobileHeader';
import BottomNav from './BottomNav';

function MainLayout() {
  const pathname = useLocation().pathname;
  const isDashboard = pathname === '/dashboard';
  return (
    <div className="min-h-dvh bg-[#FAF9F6]">
      <div className="fixed left-0 top-0 z-40 hidden h-dvh w-52 md:block">
        <Sidebar />
      </div>

      <MobileHeader key={pathname} />

      <main className={`h-dvh min-h-0 min-w-0 overflow-x-hidden overflow-y-auto overscroll-y-contain px-3 pt-[calc(4.5rem+env(safe-area-inset-top))] pb-[calc(7rem+env(safe-area-inset-bottom))] sm:px-4 md:ml-52 md:px-6 md:pt-0 md:pb-8 ${isDashboard ? 'bg-[#FAF9F6]' : 'bg-[#F8F9F8]'}`}>
        <Outlet />
      </main>

      <BottomNav />
    </div>
  );
}

export default MainLayout;
