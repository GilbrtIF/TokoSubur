import PropTypes from 'prop-types';
import { Layers } from 'lucide-react';

function OpnameSummary({ diffCount, step, error }) {
  return (
    <>
      <div className="flex min-w-0 items-start gap-3 rounded-xl bg-[#FAF9F6] p-3 sm:p-4">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#C6F25E]/50">
          <Layers size={17} />
        </span>

        <div className="min-w-0 flex-1">
          <p className="break-words text-sm font-semibold text-gray-900">
            {diffCount} {step === 'sku' ? 'Produk' : 'Bahan induk'} mempunyai selisih
          </p>
          <p className="mt-1 break-words text-xs leading-relaxed text-gray-500">
            {step === 'sku'
              ? 'Saat disimpan, stok sistem per SKU disesuaikan dengan stok fisik. Bahan induk yang belum dipecah dihitung di langkah 2.'
              : 'Hitung dalam satuan beli (karung/jeriken) yang belum dipecah. Kemasan hasil pecahan sudah dihitung di langkah 1 per SKU.'}
          </p>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-600">
          {error}
        </div>
      )}
    </>
  );
}

OpnameSummary.propTypes = {
  diffCount: PropTypes.number.isRequired,
  step: PropTypes.oneOf(['sku', 'bulk']).isRequired,
  error: PropTypes.string,
};

export default OpnameSummary;
