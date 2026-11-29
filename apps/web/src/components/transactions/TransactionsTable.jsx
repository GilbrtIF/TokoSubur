import { useMemo, useState } from 'react';
import PropTypes from 'prop-types';
import { Search } from 'lucide-react';
import { CHANNEL_STYLES, formatRupiah, toDisplayDate } from '../../utils/transactionUtils';

const PAGE_SIZE = 10;
const FILTERS = ['All', 'Offline', 'Online'];

function TransactionsTable({ transactions }) {
  const [search, setSearch] = useState('');
  const [type, setType] = useState('All');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transactions.filter((t) => {
      if (type !== 'All' && t.type !== type) return false;
      if (from && t.date < from) return false;
      if (to && t.date > to) return false;
      if (q && !`${t.orderNo} ${t.name} ${t.sku}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [transactions, search, type, from, to]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const start = (currentPage - 1) * PAGE_SIZE;
  const rows = filtered.slice(start, start + PAGE_SIZE);

  // Setiap filter berubah, kembali ke halaman 1
  const onFilter = (setter) => (value) => {
    setter(value);
    setPage(1);
  };

  return (
    <div className="rounded-2xl border border-gray-100 bg-white p-4 md:p-6">
      {/* Pencarian + filter */}
      <div className="mb-5 flex flex-col gap-3 rounded-2xl bg-[#FAF9F6] p-3 md:flex-row md:items-center">
        <div className="relative flex-1">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            value={search}
            onChange={(e) => onFilter(setSearch)(e.target.value)}
            placeholder="Search Order ID"
            className="w-full rounded-xl border border-gray-100 bg-white py-2 pl-9 pr-3 text-sm"
          />
        </div>
        <div className="flex items-center gap-2 rounded-xl border border-gray-100 bg-white px-3 py-1.5">
          <input type="date" value={from} onChange={(e) => onFilter(setFrom)(e.target.value)} className="text-sm text-gray-600" />
          <span className="text-xs text-gray-400">s/d</span>
          <input type="date" value={to} onChange={(e) => onFilter(setTo)(e.target.value)} className="text-sm text-gray-600" />
        </div>
        <div className="flex rounded-xl bg-white p-1">
          {FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => onFilter(setType)(f)}
              className={`rounded-lg px-3 py-1 text-xs font-medium ${type === f ? 'bg-black text-white' : 'text-gray-500'}`}
            >
              {f}
            </button>
          ))}
        </div>
      </div>

      {/* Tabel */}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wider text-gray-400">
              <th className="py-3 font-semibold">Tanggal</th>
              <th className="py-3 font-semibold">Order ID</th>
              <th className="py-3 font-semibold">Kanal</th>
              <th className="py-3 font-semibold">Nama Produk</th>
              <th className="py-3 text-right font-semibold">Harga</th>
              <th className="py-3 text-right font-semibold">Qty</th>
              <th className="py-3 text-right font-semibold">Total</th>
              <th className="py-3 text-right font-semibold">Source</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-10 text-center text-gray-500">Tidak ada transaksi yang cocok.</td>
              </tr>
            ) : (
              rows.map((t) => (
                <tr key={t.id} className="border-t border-gray-100">
                  <td className="py-4 text-gray-700">{toDisplayDate(t.date)}</td>
                  <td className="py-4 font-mono text-xs text-gray-700">{t.orderNo}</td>
                  <td className="py-4">
                    <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${CHANNEL_STYLES[t.channel] || 'bg-gray-100 text-gray-600'}`}>
                      {t.channel}
                    </span>
                  </td>
                  <td className="py-4">
                    <p className="font-medium text-gray-900">{t.name}</p>
                    <p className="font-mono text-[11px] text-gray-400">{t.sku}</p>
                  </td>
                  <td className="py-4 text-right text-gray-700">{formatRupiah(t.price)}</td>
                  <td className="py-4 text-right text-gray-700">{t.qty}</td>
                  <td className="py-4 text-right font-medium text-gray-900">{formatRupiah(t.total)}</td>
                  <td className="py-4 text-right text-gray-500">{t.source}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <div className="mt-4 flex flex-col gap-3 text-xs text-gray-500 md:flex-row md:items-center md:justify-between">
        <span>
          Showing {filtered.length === 0 ? 0 : start + 1}-{start + rows.length} of {filtered.length} Transactions
        </span>
        <div className="flex items-center gap-1">
          <button type="button" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)} className="rounded-lg border border-gray-200 px-3 py-1 disabled:opacity-40">
            Previous
          </button>
          {Array.from({ length: totalPages }, (_, i) => i + 1).map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => setPage(n)}
              className={`h-7 w-7 rounded-full ${n === currentPage ? 'bg-black text-white' : 'text-gray-600'}`}
            >
              {n}
            </button>
          ))}
          <button type="button" disabled={currentPage === totalPages} onClick={() => setPage(currentPage + 1)} className="rounded-lg border border-gray-200 px-3 py-1 disabled:opacity-40">
            Next
          </button>
        </div>
      </div>
    </div>
  );
}

TransactionsTable.propTypes = {
  transactions: PropTypes.arrayOf(PropTypes.object).isRequired,
};

export default TransactionsTable;
