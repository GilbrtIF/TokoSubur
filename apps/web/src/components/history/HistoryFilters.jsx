import PropTypes from 'prop-types';
import { Calendar, ChevronDown, Download } from 'lucide-react';
import { ACTIVITY_TYPES } from '../../utils/historyUtils';

const dateClass = 'min-w-0 flex-1 bg-transparent text-sm text-gray-700 outline-none';

function HistoryFilters({ from, to, type, onFromChange, onToChange, onTypeChange, onExport, onReset, canExport }) {
  const filtered = from || to || type;
  return (
    <div className="mb-6 flex flex-col items-end gap-4 rounded-2xl border border-gray-100 bg-white p-4 shadow-[0_2px_10px_rgb(0,0,0,0.02)] md:flex-row">
      {/* Rentang tanggal */}
      <div className="w-full md:w-1/3">
        <span className="mb-2 block text-[11px] font-bold uppercase tracking-wider text-gray-500">Cari tanggal</span>
        <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="flex min-w-0 items-center gap-2 rounded-xl bg-[#FAF9F6] px-3 py-2 focus-within:ring-2 focus-within:ring-[#C6F25E]"><Calendar className="shrink-0 text-gray-400" size={16} /><span className="text-[10px] text-gray-500">Dari</span><input type="date" aria-label="Dari tanggal" value={from} max={to || undefined} onChange={(e) => onFromChange(e.target.value)} className={dateClass} /></label>
          <label className="flex min-w-0 items-center gap-2 rounded-xl bg-[#FAF9F6] px-3 py-2 focus-within:ring-2 focus-within:ring-[#C6F25E]"><Calendar className="shrink-0 text-gray-400" size={16} /><span className="text-[10px] text-gray-500">Sampai</span><input type="date" aria-label="Sampai tanggal" value={to} min={from || undefined} onChange={(e) => onToChange(e.target.value)} className={dateClass} /></label>
        </div>
      </div>

      {/* Jenis aktivitas */}
      <div className="w-full md:w-1/3">
        <label className="mb-2 block text-[11px] font-bold uppercase tracking-wider text-gray-500" htmlFor="history-type">Jenis Aktivitas</label>
        <div className="relative">
          <select id="history-type" value={type} onChange={(e) => onTypeChange(e.target.value)} className="w-full cursor-pointer appearance-none rounded-xl bg-[#FAF9F6] px-4 py-2.5 text-sm text-gray-700 outline-none focus:ring-2 focus:ring-[#C6F25E]">
            <option value="">Semua jenis aktivitas</option>
            {ACTIVITY_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
        </div>
      </div>

      <div className="flex w-full gap-2 md:w-auto">
        {filtered && (
          <button type="button" onClick={onReset} className="rounded-xl px-3 py-2.5 text-sm text-gray-500 hover:text-gray-900">Reset</button>
        )}
        <button type="button" disabled={!canExport} onClick={onExport} className="flex w-full items-center justify-center gap-2 rounded-xl border border-gray-200 bg-white px-5 py-2.5 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 disabled:opacity-50 md:w-auto">
          <Download size={16} /> Export Rekap
        </button>
      </div>
    </div>
  );
}

HistoryFilters.propTypes = {
  from: PropTypes.string.isRequired,
  to: PropTypes.string.isRequired,
  type: PropTypes.string.isRequired,
  onFromChange: PropTypes.func.isRequired,
  onToChange: PropTypes.func.isRequired,
  onTypeChange: PropTypes.func.isRequired,
  onExport: PropTypes.func.isRequired,
  onReset: PropTypes.func.isRequired,
  canExport: PropTypes.bool.isRequired,
};

export default HistoryFilters;
