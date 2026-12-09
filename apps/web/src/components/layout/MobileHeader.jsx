import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { LogOut, Menu } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import logo from '../../assets/suburonline-logo.png';

function MobileHeader() {
  const { logout } = useAuth();
  const pathname = useLocation().pathname;
  const isDashboard = pathname === '/dashboard';
  const [menuPath, setMenuPath] = useState(null);
  const menuOpen = menuPath === pathname;

  return (
    <header className={`fixed left-0 top-0 z-50 flex w-full min-w-0 items-center justify-between gap-2 border-b border-[#E9E8E4] px-3 pt-[calc(0.5rem+env(safe-area-inset-top))] pb-2 sm:px-4 md:hidden ${isDashboard ? 'bg-[#FAF9F6]' : 'bg-white'}`}>
      <Link to="/dashboard" className="flex min-w-0 items-center gap-2">
        <img src={logo} alt="" className="h-8 w-8 shrink-0 object-contain" />
        <span className="truncate text-base font-bold tracking-tight text-gray-900 sm:text-lg">SuburOnline</span>
      </Link>
      <div className="flex shrink-0 items-center gap-1">
        <button type="button" aria-label="Menu lainnya" aria-expanded={menuOpen} onClick={() => setMenuPath(menuOpen ? null : pathname)} className="grid h-11 w-11 place-items-center rounded-full text-gray-600 hover:bg-gray-100"><Menu size={20} /></button>
        <button type="button" onClick={logout} aria-label="Keluar" title="Keluar" className="grid h-11 w-11 place-items-center rounded-full text-gray-500 hover:bg-gray-100 hover:text-red-600"><LogOut size={20} /></button>
      </div>
      {menuOpen && <nav aria-label="Menu lainnya" className="absolute top-full right-3 mt-2 w-52 rounded-2xl border border-[#E9E8E4] bg-white p-2 shadow-xl">
        <Link to="/data-processing" onClick={() => setMenuPath(null)} className="flex min-h-11 items-center rounded-xl px-3 text-sm text-gray-700 hover:bg-gray-50">Data Processing</Link>
        <Link to="/inventory/history" onClick={() => setMenuPath(null)} className="flex min-h-11 items-center rounded-xl px-3 text-sm text-gray-700 hover:bg-gray-50">Riwayat Stok</Link>
      </nav>}
    </header>
  );
}

export default MobileHeader;
