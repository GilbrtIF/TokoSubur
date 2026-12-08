import PropTypes from 'prop-types';
import { Calendar, ChevronDown, Download } from 'lucide-react';

function AnalyticsHeader({ periods, periodKey, onPeriodChange, onExport }) {
  return (
    <header className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Sales Analytics</h1>
        <p className="mt-1 text-xs text-gray-500">
          Pantau tren penjualan dan evaluasi performa perkembangan omzet secara real-time.
        </p>
        <p className="mt-0.5 text-xs text-red-600">Catatan: Data yang ditampilkan adalah data dummy.</p>
      </div>

      <div className="flex items-center gap-2">
        <label className="relative block">
          <span className="sr-only">Rentang tanggal</span>
          <Calendar size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <select
            value={periodKey}
            onChange={(event) => onPeriodChange(event.target.value)}
            data-testid="period-select"
            className="appearance-none rounded-xl border border-gray-200 bg-white py-2 pl-9 pr-8 text-xs font-medium text-gray-700 shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C6F25E]"
          >
            {periods.map((p) => (
              <option key={p.key} value={p.key}>
                {p.label}
              </option>
            ))}
          </select>
          <ChevronDown size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-gray-400" />
        </label>

        <button
          type="button"
          onClick={onExport}
          data-testid="export-button"
          className="inline-flex items-center gap-1.5 rounded-full bg-black px-4 py-2 text-xs font-semibold text-white transition hover:bg-gray-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C6F25E]"
        >
          <Download size={13} />
          Export
        </button>
      </div>
    </header>
  );
}

AnalyticsHeader.propTypes = {
  periods: PropTypes.arrayOf(PropTypes.shape({ key: PropTypes.string, label: PropTypes.string })).isRequired,
  periodKey: PropTypes.string.isRequired,
  onPeriodChange: PropTypes.func.isRequired,
  onExport: PropTypes.func.isRequired,
};

export default AnalyticsHeader;