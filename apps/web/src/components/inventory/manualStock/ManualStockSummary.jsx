import PropTypes from 'prop-types';
import { FileText } from 'lucide-react';

function ManualStockSummary({ skuCount, repackCount }) {
  return (
    <div className="flex min-w-0 items-start gap-3 rounded-2xl bg-[#FAF9F6] p-3 sm:p-4">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#C6F25E]/50 text-[#4A5D23]">
        <FileText size={16} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="break-words text-sm font-semibold text-gray-900">
          {repackCount > 0
            ? `${skuCount} SKU induk + ${repackCount} turunan repack akan diperbarui`
            : `Stok dari ${skuCount} SKU akan diperbarui`}
        </p>
        <p className="mt-0.5 text-xs leading-relaxed text-gray-500">
          Baris yang disimpan akan langsung memperbarui stok dan mencatat riwayat mutasi.
        </p>
      </div>
    </div>
  );
}

ManualStockSummary.propTypes = {
  skuCount: PropTypes.number.isRequired,
  repackCount: PropTypes.number.isRequired,
};

export default ManualStockSummary;
