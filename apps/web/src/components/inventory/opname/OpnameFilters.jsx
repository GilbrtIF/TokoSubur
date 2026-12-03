import PropTypes from 'prop-types';
import { Search } from 'lucide-react';

function OpnameFilters({ date, onDateChange, search, onSearchChange, current, disabled }) {
  return (
    <div className="grid min-w-0 gap-4 rounded-xl bg-[#FAF9F6] p-3 sm:grid-cols-2 sm:p-4">
      <label className="block min-w-0 text-[11px] font-semibold uppercase tracking-wider text-gray-500">
        Tanggal Hitung
        <input
          type="date"
          value={date}
          disabled={disabled}
          onChange={(event) => onDateChange(event.target.value)}
          className="mt-1 w-full min-w-0 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-normal normal-case outline-none focus:border-[#A3CC45] focus:ring-2 focus:ring-[#A3CC45]/20"
        />
      </label>

      <label className="block min-w-0 text-[11px] font-semibold uppercase tracking-wider text-gray-500">
        {current.searchLabel}
        <div className="relative mt-1 min-w-0">
          <Search
            size={15}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
          />
          <input
            type="search"
            value={search}
            disabled={disabled}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder={current.placeholder}
            className="w-full min-w-0 rounded-lg border border-gray-200 bg-white py-2 pl-9 pr-3 text-sm font-normal normal-case outline-none placeholder:text-gray-400 focus:border-[#A3CC45] focus:ring-2 focus:ring-[#A3CC45]/20"
          />
        </div>
      </label>
    </div>
  );
}

OpnameFilters.propTypes = {
  date: PropTypes.string.isRequired,
  onDateChange: PropTypes.func.isRequired,
  search: PropTypes.string.isRequired,
  onSearchChange: PropTypes.func.isRequired,
  current: PropTypes.shape({
    searchLabel: PropTypes.string.isRequired,
    placeholder: PropTypes.string.isRequired,
  }).isRequired,
  disabled: PropTypes.bool,
};

export default OpnameFilters;
