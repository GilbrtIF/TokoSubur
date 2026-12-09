import { useState } from 'react';
import PropTypes from 'prop-types';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { buildPageList, formatNumberId, formatPercent, formatRupiahShort } from '../../utils/salesAnalyticsUtils';

const PAGE_SIZE = 5;

function Shift({ value }) {
  if (!value) return <span className="text-gray-300">–</span>;
  const up = value > 0;
  return (
    <span className={`font-semibold ${up ? 'text-green-600' : 'text-red-500'}`}>
      {up ? '▲' : '▼'} {Math.abs(value)}
    </span>
  );
}

Shift.propTypes = { value: PropTypes.number.isRequired };

function ProductRankingCard({ ranking }) {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);

  const needle = query.trim().toLowerCase();
  const filtered = needle
    ? ranking.filter((r) => r.name.toLowerCase().includes(needle) || r.sku.toLowerCase().includes(needle))
    : ranking;
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const current = Math.min(page, totalPages);
  const start = (current - 1) * PAGE_SIZE;
  const visible = filtered.slice(start, start + PAGE_SIZE);

  const handleSearch = (event) => {
    setQuery(event.target.value);
    setPage(1);
  };

  return (
    <section className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-6" data-testid="ranking-card">
      <h2 className="font-bold text-gray-900">Peringkat produk</h2>
      <p className="mt-1 max-w-2xl text-xs text-gray-500">
        Urutan produk dengan omzet tertinggi pada rentang yang dipilih. Gunakan
        pencarian untuk mengetahui posisi satu produk.
      </p>

      <label className="relative mt-4 block max-w-sm">
        <span className="sr-only">Cari produk</span>
        <Search size={14} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
        <input
          type="search"
          value={query}
          onChange={handleSearch}
          placeholder="Cari nama produk atau SKU..."
          data-testid="ranking-search"
          className="min-h-11 w-full rounded-full border border-gray-200 bg-gray-50 py-2 pl-9 pr-4 text-sm text-gray-700 placeholder:text-gray-400 focus:border-gray-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C6F25E]"
        />
      </label>

      <div className="mt-4 space-y-2 md:hidden">
        {visible.length === 0 ? <p className="py-8 text-center text-xs text-gray-400">Tidak ada produk yang cocok dengan pencarian.</p> : visible.map((row) => <article key={row.sku} className="min-w-0 rounded-xl border border-gray-100 bg-gray-50 p-3 text-xs">
          <div className="flex min-w-0 items-start gap-2"><span className="shrink-0 font-bold text-gray-900">#{row.rank}</span><div className="min-w-0 flex-1"><p className="break-words font-semibold text-gray-900">{row.name}</p><p className="mt-0.5 break-all text-[10px] text-gray-400">{row.sku} · {row.category}</p></div><Shift value={row.shift} /></div>
          <dl className="mt-3 grid grid-cols-3 gap-2 border-t border-gray-200 pt-3"><div><dt className="text-gray-500">Unit</dt><dd className="font-semibold text-gray-900">{formatNumberId(row.units)}</dd></div><div><dt className="text-gray-500">Omzet</dt><dd className="break-words font-semibold text-gray-900">{formatRupiahShort(row.revenue)}</dd></div><div><dt className="text-gray-500">Kontribusi</dt><dd className="font-semibold text-gray-900">{formatPercent(row.contribution, 1)}</dd></div></dl>
        </article>)}
      </div>
      <div className="mt-4 hidden overflow-x-auto md:block">
        <table className="w-full min-w-[620px] text-left text-xs">
          <thead>
            <tr className="text-[9px] font-bold uppercase tracking-wider text-gray-400">
              <th className="py-2 pr-2 font-bold">Peringkat</th>
              <th className="px-2 py-2 font-bold">Produk</th>
              <th className="px-2 py-2 font-bold">Kategori</th>
              <th className="px-2 py-2 text-right font-bold">Unit</th>
              <th className="px-2 py-2 text-right font-bold">Omzet</th>
              <th className="px-2 py-2 text-right font-bold">Kontribusi</th>
              <th className="py-2 pl-2 text-right font-bold">Pergeseran</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {visible.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-8 text-center text-gray-400">
                  Tidak ada produk yang cocok dengan pencarian.
                </td>
              </tr>
            ) : (
              visible.map((row) => (
                <tr key={row.sku}>
                  <td className="py-3 pr-2 font-bold text-gray-900">#{row.rank}</td>
                  <td className="px-2 py-3">
                    <p className="font-semibold text-gray-900">{row.name}</p>
                    <p className="text-[9px] uppercase tracking-wide text-gray-400">{row.sku}</p>
                  </td>
                  <td className="px-2 py-3 text-gray-600">{row.category}</td>
                  <td className="px-2 py-3 text-right text-gray-600">{formatNumberId(row.units)}</td>
                  <td className="px-2 py-3 text-right font-bold text-gray-900">{formatRupiahShort(row.revenue)}</td>
                  <td className="px-2 py-3 text-right text-gray-600">{formatPercent(row.contribution, 1)}</td>
                  <td className="py-3 pl-2 text-right">
                    <Shift value={row.shift} />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-[10px] text-gray-400" data-testid="ranking-count">
          {filtered.length === 0
            ? 'Menampilkan 0 SKU'
            : `Menampilkan ${start + 1}–${start + visible.length} dari ${formatNumberId(filtered.length)} SKU`}
        </p>
        <nav aria-label="Halaman peringkat" className="flex items-center gap-1">
          <button
            type="button"
            aria-label="Halaman sebelumnya"
            disabled={current === 1}
            onClick={() => setPage(current - 1)}
            className="flex h-11 w-11 items-center justify-center rounded-full text-gray-500 hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronLeft size={13} />
          </button>
          <span className="min-w-12 text-center text-xs text-gray-500 sm:hidden">{current}/{totalPages}</span>
          <span className="hidden items-center gap-1 sm:flex">{buildPageList(current, totalPages).map((item, index) =>
            item === '…' ? (
              <span key={`gap-${index}`} className="px-1 text-xs text-gray-400">
                …
              </span>
            ) : (
              <button
                key={item}
                type="button"
                aria-current={item === current ? 'page' : undefined}
                onClick={() => setPage(item)}
                className={`flex h-10 min-w-10 items-center justify-center rounded-full px-2 text-[11px] font-semibold ${
                  item === current ? 'bg-black text-white' : 'text-gray-500 hover:bg-gray-100'
                }`}
              >
                {item}
              </button>
            ),
          )}</span>
          <button
            type="button"
            aria-label="Halaman berikutnya"
            disabled={current === totalPages}
            onClick={() => setPage(current + 1)}
            className="flex h-11 w-11 items-center justify-center rounded-full text-gray-500 hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronRight size={13} />
          </button>
        </nav>
      </div>

      <p className="mt-4 text-[10px] leading-4 text-gray-400">
        Kontribusi = omzet produk dibagi total omzet seluruh produk. Pergeseran membandingkan peringkat dengan periode
        sebelumnya (▲ naik, ▼ turun). Produk yang tidak terjual pada rentang ini tidak ditampilkan.
      </p>
    </section>
  );
}

ProductRankingCard.propTypes = {
  ranking: PropTypes.arrayOf(PropTypes.object).isRequired,
};

export default ProductRankingCard;
