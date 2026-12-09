import { useState } from 'react';
import PropTypes from 'prop-types';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { formatNumberId, formatPercent } from '../../utils/salesAnalyticsUtils';

const PAGE_SIZE = 5;

function LowConversionCard({ median, rows }) {
  const [page, setPage] = useState(1);
  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const current = Math.min(page, totalPages);
  const start = (current - 1) * PAGE_SIZE;
  const visible = rows.slice(start, start + PAGE_SIZE);
  const maxKlik = Math.max(...rows.map((r) => r.klik), 1);

  return (
    <section className="min-w-0 rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-6" data-testid="low-conversion-card">
      <h2 className="font-bold text-gray-900">Produk yang Sering Diklik, tetapi Jarang Dibeli</h2>
      <p className="mt-1 max-w-md text-xs text-gray-500">
        {rows.length} produk dengan klik terbanyak yang konversinya di bawah median ({formatPercent(median, 2)}). Periksa
        kembali foto, deskripsi, dan harga tayangnya.
      </p>

      {rows.length === 0 ? <p className="mt-4 rounded-xl bg-gray-50 p-4 text-xs text-gray-500">Belum ada produk dengan konversi di bawah median pada periode ini.</p> : <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[440px] text-left text-xs">
          <thead>
            <tr className="text-[9px] font-bold uppercase tracking-wider text-gray-400">
              <th className="py-2 pr-2 font-bold">Produk</th>
              <th className="px-2 py-2 font-bold">Klik</th>
              <th className="px-2 py-2 text-right font-bold">Pesanan</th>
              <th className="py-2 pl-2 text-right font-bold">Konversi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {visible.map((row) => (
              <tr key={row.sku}>
                <td className="py-2.5 pr-2">
                  <p className="font-semibold text-gray-900">{row.name}</p>
                  <p className="text-[9px] uppercase tracking-wide text-gray-400">{row.sku}</p>
                </td>
                <td className="px-2 py-2.5">
                  <div className="flex items-center gap-2">
                    <div className="h-1 w-16 rounded-full bg-gray-100">
                      <div className="h-1 rounded-full bg-gray-900" style={{ width: `${(row.klik / maxKlik) * 100}%` }} />
                    </div>
                    <span className="font-semibold text-gray-700">{formatNumberId(row.klik)}</span>
                  </div>
                </td>
                <td className="px-2 py-2.5 text-right text-gray-600">{formatNumberId(row.pesanan)}</td>
                <td className="py-2.5 pl-2 text-right font-bold text-gray-700">{formatPercent(row.konversi, 2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      }

      {rows.length > 0 && <div className="mt-3 flex items-center justify-between text-[10px] text-gray-400">
        <span>
          Menampilkan {start + 1}–{start + visible.length} dari {rows.length} SKU
        </span>
        <div className="flex gap-1.5">
          <button
            type="button"
            aria-label="Halaman sebelumnya"
            disabled={current === 1}
            onClick={() => setPage(current - 1)}
            className="flex h-7 w-7 items-center justify-center rounded-full border border-gray-200 text-gray-500 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronLeft size={13} />
          </button>
          <button
            type="button"
            aria-label="Halaman berikutnya"
            disabled={current === totalPages}
            onClick={() => setPage(current + 1)}
            className="flex h-7 w-7 items-center justify-center rounded-full border border-gray-200 text-gray-500 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronRight size={13} />
          </button>
        </div>
      </div>}
    </section>
  );
}

LowConversionCard.propTypes = {
  median: PropTypes.number.isRequired,
  rows: PropTypes.arrayOf(PropTypes.object).isRequired,
};

export default LowConversionCard;
