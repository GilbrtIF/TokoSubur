import { LayoutGrid, Box, CreditCard, TrendingUp, Sparkles, LogOut, MoreHorizontal } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import logo from '../../assets/suburonline-logo.png';

const groups = [
  { title: 'WORKSPACE', items: [
    { label: 'Dashboard', path: '/dashboard', icon: LayoutGrid },
    { label: 'Inventory', path: '/inventory', icon: Box },
    { label: 'Transactions', path: '/transactions', icon: CreditCard },
    { label: 'Sales Analytics', path: '/analytics', icon: TrendingUp },
  ] },
  { title: 'INTELLIGENCE', items: [{ label: 'AI Agents', path: '/ai-agents', icon: Sparkles }] },
];

function Sidebar() {
  const { pathname } = useLocation();
  const { user, logout } = useAuth();
  const name = user?.name || 'Fauzi';
  return <aside className="fixed left-0 top-0 flex h-dvh w-52 flex-col border-r border-[#ECEBE7] bg-white p-3.5">
    <Link to="/dashboard" className="mb-7 mt-1 flex items-center gap-2 px-1">
      <img src={logo} alt="" className="h-8 w-8 shrink-0 object-contain" />
      <span className="text-[15px] font-bold tracking-tight text-gray-900">SuburOnline</span>
    </Link>
    <div className="flex-1 space-y-6 overflow-y-auto">{groups.map((group) => <section key={group.title}>
      <h2 className="mb-2 px-2 text-[9px] font-bold tracking-[.1em] text-[#A09E96]">{group.title}</h2>
      <div className="space-y-1">{group.items.map(({ label, path, icon: Icon }) => {
        const active = pathname === path;
        return <Link key={path} to={path} className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[11px] transition ${active ? 'bg-black font-medium text-white' : 'text-[#68665F] hover:bg-[#F7F6F2]'}`}>
          <Icon size={15} className={active ? 'text-[#D7F45E]' : 'text-[#8A887F]'}/>{label}
        </Link>;
      })}</div>
    </section>)}</div>
    <div className="border-t border-[#F0EFEB] pt-2">
      <button type="button" onClick={logout} className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[11px] text-[#68665F] hover:bg-[#F7F6F2]"><LogOut size={15} className="text-[#8A887F]"/>Keluar</button>
      <div className="mt-2 flex items-center gap-2 rounded-xl border border-[#ECEBE7] bg-[#FAF9F6] p-2">
        <span className="grid h-6 w-6 place-items-center rounded-md bg-[#DDF28A] text-[9px] font-bold">{name.slice(0,2).toUpperCase()}</span>
        <span className="flex-1 truncate text-[10px] font-semibold">{name}</span><button aria-label="Opsi profil" className="text-[#88867F]"><MoreHorizontal size={15}/></button>
      </div>
    </div>
  </aside>;
}

export default Sidebar;
