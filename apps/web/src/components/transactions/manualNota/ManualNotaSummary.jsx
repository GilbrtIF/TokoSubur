import PropTypes from 'prop-types';
import { Layers } from 'lucide-react';
import { formatRupiah } from '../../../utils/transactionUtils';

function ManualNotaSummary({ skuCount, grandTotal }) {
  return (
    <section className="flex min-w-0 flex-col gap-3 rounded-xl bg-[#FAF9F6] p-3 sm:flex-row sm:items-center sm:justify-between sm:p-4">
      <div className="flex min-w-0 items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#C6F25E]/50">
          <Layers size={17} />
        </span>
        <div className="min-w-0">
          <p className="break-words text-sm font-semibold text-gray-900">
            Stok dari {skuCount} SKU akan otomatis berkurang
          </p>
          <p className="mt-1 text-xs leading-relaxed text-gray-500">
            Nota penjualan dan mutasi keluar langsung tercatat di database.
          </p>
        </div>
      </div>

      <div className="shrink-0 sm:text-right">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-400">
          Total Nota
        </p>
        <p className="text-lg font-bold text-gray-900">
          {formatRupiah(grandTotal)}
        </p>
      </div>
    </section>
  );
}

ManualNotaSummary.propTypes = {
  skuCount: PropTypes.number.isRequired,
  grandTotal: PropTypes.number.isRequired,
};

export default ManualNotaSummary;
