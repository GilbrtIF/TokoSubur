import PropTypes from 'prop-types';
import { Download } from 'lucide-react';
import { PERIODS } from '../../utils/mockDashboard';
import { formatToday } from '../../utils/dashboardUtils';

function DashboardHeader({ name, period, onPeriodChange, onExport, canExport }) {
  return (
    <div className="mb-6 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
      <div>
        <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-gray-500">{formatToday()}</p>
        <h1 className="text-2xl font-bold text-gray-900 md:text-3xl">Welcome Back, {name}</h1>
        <p className="mt-1 max-w-md text-sm text-gray-500">
          Pantau kondisi persediaan toko hari ini dan pastikan setiap kebutuhan stok tetap terpenuhi.
        </p>
      </div>

      <div className="flex items-center justify-between gap-3 md:justify-end">
        <div role="tablist" aria-label="Periode" className="flex rounded-full bg-gray-100 p-1">
          {PERIODS.map((p) => (
            <button
              key={p.key}
              type="button"
              role="tab"
              aria-selected={period === p.key}
              onClick={() => onPeriodChange(p.key)}
              className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
                period === p.key ? 'bg-black text-white' : 'text-gray-500 hover:text-gray-900'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={onExport}
          disabled={!canExport}
          className="flex items-center gap-2 rounded-full bg-black px-4 py-2 text-xs font-medium text-white disabled:opacity-50"
        >
          <Download size={14} className="text-[#C6F25E]" /> Export
        </button>
      </div>
    </div>
  );
}

DashboardHeader.propTypes = {
  name: PropTypes.string.isRequired,
  period: PropTypes.string.isRequired,
  onPeriodChange: PropTypes.func.isRequired,
  onExport: PropTypes.func.isRequired,
  canExport: PropTypes.bool.isRequired,
};

export default DashboardHeader;
