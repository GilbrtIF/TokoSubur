import { NavLink } from 'react-router-dom';
import {
  LayoutGrid,
  Box,
  CreditCard,
  TrendingUp,
  Sparkles,
} from 'lucide-react';

function BottomNav() {
  const menus = [
    { label: 'Inventory', path: '/inventory', icon: <Box size={20} /> },
    { label: 'Dashboard', path: '/dashboard', icon: <LayoutGrid size={20} /> },
    { label: 'Transactions', path: '/transactions', icon: <CreditCard size={20} /> },
    { label: 'Analytics', path: '/analytics', icon: <TrendingUp size={20} /> },
    { label: 'AI Agents', path: '/ai-agents', icon: <Sparkles size={20} /> },
  ];

  return (
    <nav
      aria-label="Navigasi utama"
      className="md:hidden fixed bottom-0 left-0 z-50 w-full border-t border-gray-100 bg-white/95 px-2 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] backdrop-blur"
    >
      <div className="mx-auto flex w-full max-w-xl items-center justify-around gap-1">
        {menus.map((menu) => (
          <NavLink
            key={menu.path}
            to={menu.path}
            className={({ isActive }) =>
              `flex min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-xl px-1 py-2 transition-colors ${
                isActive
                  ? 'bg-black text-white'
                  : 'text-gray-500 hover:bg-gray-50'
              }`
            }
          >
            {({ isActive }) => (
              <>
                <span className={isActive ? 'text-[#C6F25E]' : ''}>
                  {menu.icon}
                </span>
                <span
                  className={`text-center text-[9px] leading-tight ${
                    isActive ? 'font-bold' : 'font-medium'
                  }`}
                >
                  {menu.label}
                </span>
              </>
            )}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}

export default BottomNav;
