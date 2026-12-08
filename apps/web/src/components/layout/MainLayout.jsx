import { Outlet } from 'react-router-dom';
import Sidebar from './Sidebar';
import MobileHeader from './MobileHeader';
import BottomNav from './BottomNav';

function MainLayout() {
  return (
    <div className="min-h-dvh bg-[#FAF9F6]">
      <div className="fixed left-0 top-0 z-40 hidden h-dvh w-52 md:block">
        <Sidebar />
      </div>

      <MobileHeader />

      <main className="h-dvh min-h-0 overflow-y-auto overscroll-y-contain bg-[#F8F9F8] px-4 pt-[calc(4.5rem+env(safe-area-inset-top))] pb-[calc(6rem+env(safe-area-inset-bottom))] md:ml-52 md:px-6 md:pt-0 md:pb-8">
        <Outlet />
      </main>

      <BottomNav />
    </div>
  );
}

export default MainLayout;
