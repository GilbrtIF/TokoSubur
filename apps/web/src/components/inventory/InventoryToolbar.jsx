
import { Search } from 'lucide-react';
import useInput from '../../hooks/useInput';
import PropTypes from 'prop-types';

function InventoryToolbar({
  searchQuery,
  onSearchChange,
  activeFilter,
  onFilterChange,
}) {
  const [localSearch, onLocalSearchChange] = useInput(searchQuery);

  const handleSearch = (e) => {
    onLocalSearchChange(e);
    onSearchChange(e.target.value);
  };

  const filters = ['All', 'Aman', 'Waspada', 'Kritis', 'Selisih Opname'];

  return (
    <div className="mb-6 flex min-w-0 flex-col gap-3 rounded-xl border border-gray-200 bg-white p-3 shadow-[0_2px_10px_rgb(0,0,0,0.02)] md:flex-row md:items-center md:justify-between">

      {/* Search Bar */}
      <div className="relative w-full min-w-0 md:w-1/2">
        <Search
          className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400"
          size={18}
        />

        <input
          type="text"
          placeholder="Cari SKU atau nama produk..."
          value={localSearch}
          onChange={handleSearch}
          className="h-11 w-full rounded-lg border border-gray-200 bg-gray-50 py-2.5 pl-11 pr-4 text-sm text-gray-700 outline-none transition-all placeholder:text-gray-400 focus:border-[#A3CC45] focus:bg-white focus:ring-2 focus:ring-[#A3CC45]/20"
        />
      </div>

      {/* Filter Tabs */}
      <div className="flex w-full min-w-0 items-center gap-1 overflow-x-auto pb-1 scrollbar-hide md:w-auto md:flex-1 md:justify-end md:overflow-visible md:pb-0">
        {filters.map((filter) => (
          <button
            key={filter}
            type="button"
            onClick={() => onFilterChange(filter)}
            className={`shrink-0 rounded-lg px-3 py-2 text-xs font-semibold whitespace-nowrap transition-colors ${
              activeFilter === filter
                ? 'bg-black text-white'
                : 'text-gray-500 hover:bg-gray-100 hover:text-gray-900'
            }`}
          >
            {filter}
          </button>
        ))}
      </div>

    </div>
  );
}

InventoryToolbar.propTypes = {
  searchQuery: PropTypes.string.isRequired,
  onSearchChange: PropTypes.func.isRequired,
  activeFilter: PropTypes.string.isRequired,
  onFilterChange: PropTypes.func.isRequired,
};

export default InventoryToolbar;
