import { useState } from 'react';
import PropTypes from 'prop-types';
import { LogOut } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { useDashboard } from '../hooks/useDashboard';
import DashboardHeader from '../components/dashboard/DashboardHeader';
import StatCard from '../components/dashboard/StatCard';
import RevenueTrendCard from '../components/dashboard/RevenueTrendCard';
import ChannelShareCard from '../components/dashboard/ChannelShareCard';
import ProductForecastCard from '../components/dashboard/ProductForecastCard';
import TopProductsCard from '../components/dashboard/TopProductsCard';
import { PERIODS } from '../utils/mockDashboard';
import { downloadDashboardCsv, formatNumber, formatOmzet } from '../utils/dashboardUtils';

const NOTE = 'vs. Previous Period';

function Placeholder({ children }) {
  return (
    <div className="rounded-2xl border border-gray-100 bg-white py-16 text-center text-sm text-gray-400">{children}</div>
  );
}
Placeholder.propTypes = { children: PropTypes.node };

function DashboardPage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [period, setPeriod] = useState('all');
  const { data, loading, error } = useDashboard(period);

  const firstName = (user?.name || 'Pengguna').split(' ')[0];
  const periodLabel = PERIODS.find((p) => p.key === period)?.label ?? '';

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  return (
    <div className="mx-auto w-full max-w-7xl">
      <DashboardHeader
        name={firstName}
        period={period}
        onPeriodChange={setPeriod}
        onExport={() => data && downloadDashboardCsv(data, periodLabel)}
        canExport={!!data && !loading}
      />

      {error && <Placeholder>{error}</Placeholder>}
      {!error && loading && !data && <Placeholder>Memuat data...</Placeholder>}
      {!error && !loading && !data && <Placeholder>Belum ada data penjualan untuk periode ini.</Placeholder>}

      {!error && data && (
        <div className={`space-y-4 transition-opacity md:space-y-5 ${loading ? 'opacity-60' : ''}`}>
          <div className="grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-4">
            <StatCard label="Total Omzet" value={formatOmzet(data.kpi.omzet)} delta={data.kpi.delta.omzet} note={NOTE} />
            <StatCard label="Unit Terjual" value={formatNumber(data.kpi.unit)} delta={data.kpi.delta.unit} note={NOTE} />
            <StatCard label="Total Transaksi" value={formatNumber(data.kpi.transaksi)} delta={data.kpi.delta.transaksi} note={NOTE} />
            <StatCard label="SKU Kritis" value={formatNumber(data.kpi.skuKritis)} note="Perlu Tindakan Segera" labelClass="text-rose-500" noteClass="text-gray-400" />
          </div>

          <div className="grid gap-4 md:gap-5 xl:grid-cols-3">
            <div className="xl:col-span-2">
              <RevenueTrendCard trend={data.trend} channels={data.channels} />
            </div>
            <ChannelShareCard channels={data.channels} />
          </div>

          <div className="grid gap-4 md:gap-5 lg:grid-cols-2">
            <ProductForecastCard items={data.forecast} />
            <TopProductsCard items={data.topProducts} />
          </div>
        </div>
      )}

      <div className="mt-8 flex justify-center">
        <button type="button" onClick={handleLogout} className="flex items-center gap-2 rounded-full border border-gray-200 bg-white px-4 py-2 text-xs font-medium text-gray-600 hover:bg-gray-50">
          <LogOut size={14} /> Keluar dari sistem
        </button>
      </div>
    </div>
  );
}

export default DashboardPage;
