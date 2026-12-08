import { Link } from 'react-router-dom';
import { LogOut, Settings } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import logo from '../../assets/suburonline-logo.png';

function MobileHeader() {
  const { user, logout } = useAuth();
  const initial = user?.name ? user.name.charAt(0).toUpperCase() : 'U';

  return (
    <header className="fixed left-0 top-0 z-50 flex w-full items-center justify-between border-b border-gray-100 bg-white px-4 pt-[calc(0.75rem+env(safe-area-inset-top))] pb-3 md:hidden">
      <Link to="/dashboard" className="flex items-center gap-2">
        <img src={logo} alt="" className="h-8 w-8 shrink-0 object-contain" />
        <span className="text-lg font-bold tracking-tight text-gray-900">SuburOnline</span>
      </Link>
      <div className="flex items-center gap-4">
        <Link to="/settings" className="text-gray-500 hover:text-black"><Settings size={20} /></Link>
        <button type="button" onClick={logout} aria-label="Keluar" className="text-gray-500 hover:text-red-600"><LogOut size={20} /></button>
        <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#D9F56C] text-sm font-bold text-black">{initial}</div>
      </div>
    </header>
  );
}

export default MobileHeader;
