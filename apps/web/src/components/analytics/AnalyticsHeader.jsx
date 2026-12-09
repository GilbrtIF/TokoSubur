import PropTypes from 'prop-types';
import { Upload } from 'lucide-react';
import MonthCalendarPicker from '../ui/MonthCalendarPicker';

function AnalyticsHeader({ range, onPeriodChange, onImport }) {
  return (
    <header className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Sales Analytics</h1>
        <p className="mt-1 text-xs text-gray-500">
          Pantau tren penjualan dan evaluasi performa perkembangan omzet secara real-time.
        </p>
      </div>

      <div className="flex min-w-0 flex-col gap-2 min-[390px]:flex-row min-[390px]:items-center">
        <MonthCalendarPicker mode="range" value={range} onChange={onPeriodChange} minMonths={3} panelAlign="md" />

        <button
          type="button"
          onClick={onImport}
          data-testid="import-metrics-button"
          className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full bg-black px-4 py-2 text-xs font-semibold text-white transition hover:bg-gray-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C6F25E]"
        >
          <Upload size={13} />
          Import Metrik
        </button>
      </div>
    </header>
  );
}

AnalyticsHeader.propTypes = {
  range: PropTypes.shape({ from: PropTypes.string, to: PropTypes.string }).isRequired,
  onPeriodChange: PropTypes.func.isRequired,
  onImport: PropTypes.func.isRequired,
};

export default AnalyticsHeader;
