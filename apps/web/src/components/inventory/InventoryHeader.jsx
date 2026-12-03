import { Link } from 'react-router-dom';
import PropTypes from 'prop-types';
import { History, ClipboardList, PackagePlus } from 'lucide-react';

const formatLastUpdatedDate = (value) => {
  if (!value) return 'Belum tersedia';

  // API mengirim tanggal YYYY-MM-DD. Parse sebagai tanggal lokal agar
  // tanggal tidak bergeser akibat konversi zona waktu UTC.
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
  onStockClick,
  onOpnameClick,
}) {
  return (
    <div className="mb-6">
      {/* Breadcrumb */}
      <div className="mb-4 flex items-center gap-2 text-sm text-gray-500">
        <span>Workspace</span>
        <span>/</span>
        <span className="font-medium text-gray-900">Inventory</span>
      </div>

      {/* Action Bar */}
      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
        <div className="flex w-max items-center gap-2 rounded-full bg-[#F4F9E8] px-3 py-1.5 text-xs font-medium text-[#6B8E23]">
          <span className="h-2 w-2 rounded-full bg-[#6B8E23]" />
          Last updated: {formatLastUpdatedDate(lastUpdatedDate)}
        </div>

        <div className="grid w-full grid-cols-3 gap-2 md:flex md:w-auto md:items-center md:gap-3">
          <Link
            to="/inventory/history"
            className="flex min-w-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-gray-200 bg-white px-1.5 py-2 text-[10px] font-medium text-gray-700 hover:bg-gray-50 min-[375px]:px-2 min-[375px]:text-xs sm:px-4 sm:text-sm"
          >
            <History size={15} className="shrink-0" /> Riwayat Stok
          </Link>

          <button
            type="button"
            onClick={onOpnameClick}
            className="flex min-w-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-gray-200 bg-white px-1.5 py-2 text-[10px] font-medium text-gray-700 hover:bg-gray-50 min-[375px]:px-2 min-[375px]:text-xs sm:px-4 sm:text-sm"
          >
            <ClipboardList size={15} className="shrink-0" /> Stok Opname
          </button>

          <button
            type="button"
            onClick={onStockClick}
            className="flex min-w-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[#C6F25E] px-1.5 py-2 text-[10px] font-semibold text-black hover:bg-[#b5e04c] min-[375px]:px-2 min-[375px]:text-xs sm:px-4 sm:text-sm"
          >
            <PackagePlus size={15} className="shrink-0" />
            Catat Stok
          </button>
                  </div>
                </div>
              </div>
            );
          }

InventoryHeader.propTypes = {
  lastUpdatedDate: PropTypes.string,
  onStockClick: PropTypes.func,
  onOpnameClick: PropTypes.func,
};

export default InventoryHeader;
