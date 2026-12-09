import { Link } from 'react-router-dom';
import PropTypes from 'prop-types';
import { History, ClipboardList, PackagePlus, Upload } from 'lucide-react';

const formatLastUpdatedDate = (value) => {
  if (!value) return 'Belum tersedia';

  const datePart = String(value).slice(0, 10);
  const date = new Date(`${datePart}T00:00:00`);

  if (Number.isNaN(date.getTime())) return 'Belum tersedia';

  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
};

function InventoryHeader({
  lastUpdatedDate,
  onImportClick,
  onManualStockClick,
  onOpnameClick,
}) {
  const buttonClass =
    'flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-lg border px-2 py-2 text-center text-xs font-medium leading-tight transition-colors sm:px-4 sm:text-sm';

  return (
    <div className="mb-6">
      <div className="mb-4 flex items-center gap-2 text-sm text-gray-500">
        <span>Workspace</span>
        <span>/</span>
        <span className="font-medium text-gray-900">Inventory</span>
      </div>

      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
        <div className="flex w-fit max-w-full items-center gap-2 rounded-full bg-[#F4F9E8] px-3 py-1.5 text-xs font-medium text-[#6B8E23]">
          <span className="h-2 w-2 rounded-full bg-[#6B8E23]" />
          Last updated: {formatLastUpdatedDate(lastUpdatedDate)}
        </div>

        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center sm:gap-3">
          <Link
            to="/inventory/history"
            className={`${buttonClass} border-gray-200 bg-white text-gray-700 hover:bg-gray-50`}
          >
            <History size={15} className="shrink-0" />
            Riwayat Stok
          </Link>

          <button
            type="button"
            onClick={onOpnameClick}
            className={`${buttonClass} border-gray-200 bg-white text-gray-700 hover:bg-gray-50`}
          >
            <ClipboardList size={15} className="shrink-0" />
            Stok Opname
          </button>

          <button
            type="button"
            onClick={onManualStockClick}
            className={`${buttonClass} border-gray-200 bg-white text-gray-700 hover:bg-gray-50`}
          >
            <PackagePlus size={15} className="shrink-0" />
            Catat Stok Manual
          </button>

          <button
            type="button"
            onClick={onImportClick}
            className={`${buttonClass} border-[#C6F25E] bg-[#C6F25E] font-semibold text-black hover:bg-[#b5e04c]`}
          >
            <Upload size={15} className="shrink-0" />
            Import Stok
          </button>
        </div>
      </div>
    </div>
  );
}

InventoryHeader.propTypes = {
  lastUpdatedDate: PropTypes.string,
  onImportClick: PropTypes.func,
  onManualStockClick: PropTypes.func,
  onOpnameClick: PropTypes.func,
};

export default InventoryHeader;
