import PropTypes from 'prop-types';
import { Calendar, Search } from 'lucide-react';

function ManualStockInformation({ date, onDateChange, search, onSearchChange }) {
  return (
    <div className="grid min-w-0 gap-4 rounded-2xl bg-[#FAF9F6] p-3 sm:grid-cols-2 sm:p-4">
      <label className="block min-w-0 text-[11px] font-semibold uppercase tracking-wider text-gray-500">
        Tanggal Pencatatan
        <div className="relative mt-1">
          <Calendar
            size={14}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
          />
          <input
            type="date"
            value={date}
            onChange={(event) => onDateChange(event.target.value)}
            className="w-full min-w-0 rounded-xl border border-gray-200 bg-white py-2 pl-8 pr-3 text-sm font-normal normal-case outline-none focus:border-[#A3CC45] focus:ring-2 focus:ring-[#C6F25E]/50"
          />
        </div>
      </label>

      <label className="block min-w-0 text-[11px] font-semibold uppercase tracking-wider text-gray-500">
        Cari Produk / SKU
        <div className="relative mt-1">
          <Search
            size={14}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
          />
          <input
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="Cari nama produk atau SKU"
            className="w-full min-w-0 rounded-xl border border-gray-200 bg-white py-2 pl-8 pr-3 text-sm font-normal normal-case outline-none focus:border-[#A3CC45] focus:ring-2 focus:ring-[#C6F25E]/50"
          />
        </div>
      </label>
    </div>
  );
}

ManualStockInformation.propTypes = {
  date: PropTypes.string.isRequired,
  onDateChange: PropTypes.func.isRequired,
  search: PropTypes.string.isRequired,
  onSearchChange: PropTypes.func.isRequired,
};

export default ManualStockInformation;
