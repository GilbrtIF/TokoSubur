import { useState } from 'react';
import PropTypes from 'prop-types';
import { Eye, Search, X } from 'lucide-react';
import { CHANNEL_STYLES, formatRupiah, toDisplayDate } from '../../utils/transactionUtils';
import { getTransactionById } from '../../services/transactionService';

function TransactionsTable({
  transactions,
  meta,
  isLoading,
  search,
  onSearchChange,
  sku,
  onSkuChange,
  kanal,
  onKanalChange,
  channelOptions,
  from,
  onFromChange,
  to,
  onToChange,
  page,
  onPageChange,
}) {
  const [selectedDetail, setSelectedDetail] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState('');

  const limit = meta?.limit || 10;
  const total = meta?.total ?? transactions.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const currentPage = Math.min(page, totalPages);
  const start = (currentPage - 1) * limit;

  const openDetail = async (transactionId) => {
    try {
      setLoadingDetail(true);
      setDetailError('');
      const detail = await getTransactionById(transactionId);
      setSelectedDetail(detail);
    } catch (err) {
      setDetailError(err.message || 'Gagal memuat detail transaksi.');
    } finally {
      setLoadingDetail(false);
    }
  };

  return (
    <div className="rounded-2xl border border-gray-100 bg-white p-4 md:p-6">
      {/* Pencarian + Filter */}
      <div className="mb-5 grid min-w-0 grid-cols-1 gap-3 rounded-2xl bg-[#FAF9F6] p-3 sm:grid-cols-2 lg:flex lg:items-center">
        <div className="relative min-w-0 sm:col-span-2 lg:flex-1">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Cari Order ID..."
            className="w-full rounded-xl border border-gray-100 bg-white py-2 pl-9 pr-3 text-sm"
          />
        </div>

        <input
          value={sku}
          onChange={(e) => onSkuChange(e.target.value)}
          placeholder="Filter SKU (persis)"
          aria-label="Filter SKU"
          className="w-full min-w-0 rounded-xl border border-gray-100 bg-white px-3 py-2 text-sm uppercase placeholder:normal-case lg:w-44"
        />

        <div className="grid min-w-0 grid-cols-2 gap-2 sm:col-span-2 lg:flex lg:items-center">
          <label className="min-w-0 text-[10px] font-medium text-gray-500">
            Dari tanggal
            <input
              type="date"
              value={from}
              max={to || undefined}
              onChange={(e) => onFromChange(e.target.value)}
              className="mt-1 w-full min-w-0 rounded-lg border border-gray-100 bg-white px-2 py-2 text-xs text-gray-600 sm:text-sm"
            />
          </label>
          <label className="min-w-0 text-[10px] font-medium text-gray-500">
            Sampai tanggal
            <input
              type="date"
              value={to}
              min={from || undefined}
              onChange={(e) => onToChange(e.target.value)}
              className="mt-1 w-full min-w-0 rounded-lg border border-gray-100 bg-white px-2 py-2 text-xs text-gray-600 sm:text-sm"
            />
          </label>
        </div>

        {/* Filter Kanal Penjualan */}
        <div className="
          grid w-full min-w-0 grid-cols-2 gap-2
          rounded-xl bg-white p-2
          sm:col-span-2 sm:grid-cols-3
          lg:flex lg:flex-wrap lg:items-center
          lg:justify-start lg:max-w-[360px]
        ">
          {channelOptions.map((ch) => (
            <button
              key={ch}
              type="button"
              onClick={() => onKanalChange(ch)}
              className={`
                flex min-h-9 min-w-0 items-center
                justify-center rounded-lg
                px-2 py-2 text-center
                text-xs font-medium leading-tight
                break-words transition-colors
                lg:w-auto
                ${
                  kanal === ch
                    ? 'bg-black text-white shadow-sm'
                    : 'bg-gray-50 text-gray-500 hover:bg-gray-100 hover:text-gray-800'
                }
              `}
            >
              {ch}
            </button>
          ))}
        </div>
      </div>

      {detailError && (
        <p role="alert" className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">
          {detailError}
        </p>
      )}

      {/* Tabel */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full min-w-[900px] text-sm">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wider text-gray-400">
              <th className="py-3 font-semibold">Tanggal</th>
              <th className="py-3 font-semibold">Order ID</th>
              <th className="py-3 font-semibold">Kanal</th>
              <th className="py-3 font-semibold">Ringkasan Produk</th>
              <th className="py-3 text-right font-semibold">Item</th>
              <th className="py-3 text-right font-semibold">Qty</th>
              <th className="py-3 text-right font-semibold">Total</th>
              <th className="py-3 text-right font-semibold">Source</th>
              <th className="py-3 text-center font-semibold">Detail</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <tr>
                <td colSpan={9} className="py-12 text-center">
                  <div className="mx-auto h-7 w-7 animate-spin rounded-full border-b-2 border-gray-900" />
                </td>
              </tr>
            ) : transactions.length === 0 ? (
              <tr>
                <td colSpan={9} className="py-10 text-center text-gray-500">
                  Tidak ada transaksi yang cocok.
                </td>
              </tr>
            ) : (
              transactions.map((t) => (
                <tr key={t.transactionId} className="border-t border-gray-100 hover:bg-gray-50/50">
                  <td className="py-4 whitespace-nowrap text-gray-700">
                    {toDisplayDate(t.tanggal)}
                  </td>
                  <td className="py-4 font-mono text-xs text-gray-700">
                    {t.transactionId}
                    {t.orderNoGenerated && (
                      <span className="ml-1.5 rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-sans text-gray-500">
                        Auto
                      </span>
                    )}
                  </td>
                  <td className="py-4">
                    <span
                      className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                        CHANNEL_STYLES[t.kanal] || 'bg-gray-100 text-gray-600'
                      }`}
                    >
                      {t.kanal}
                    </span>
                  </td>
                  <td className="py-4 max-w-xs truncate font-medium text-gray-900">
                    {t.ringkasanProduk || '-'}
                  </td>
                  <td className="py-4 text-right text-gray-600">{t.jumlahItem}</td>
                  <td className="py-4 text-right text-gray-700">{t.totalQty}</td>
                  <td className="py-4 text-right font-medium text-gray-900">
                    {formatRupiah(t.totalRevenue)}
                  </td>
                  <td className="py-4 text-right text-xs text-gray-500">
                    {t.batchId ? 'Import' : 'Manual'}
                  </td>
                  <td className="py-4 text-center">
                    <button
                      type="button"
                      disabled={loadingDetail}
                      onClick={() => openDetail(t.transactionId)}
                      title="Lihat rincian item"
                      className="inline-flex items-center justify-center rounded-lg border border-gray-200 p-1.5 text-gray-600 hover:bg-gray-100"
                    >
                      <Eye size={14} />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Tampilan berbentuk kartu untuk layar mobile */}
      <div className="space-y-3 md:hidden">
        {isLoading ? (
          <div className="flex h-32 items-center justify-center rounded-xl border border-gray-100">
            <div className="h-7 w-7 animate-spin rounded-full border-b-2 border-gray-900" />
          </div>
        ) : transactions.length === 0 ? (
          <div className="rounded-xl border border-gray-100 px-4 py-10 text-center text-sm text-gray-500">
            Tidak ada transaksi yang cocok.
          </div>
        ) : (
          transactions.map((transaction) => (
            <article
              key={transaction.transactionId}
              className="min-w-0 rounded-xl border border-gray-100 bg-white p-4 shadow-sm"
            >
              <div className="flex min-w-0 items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs text-gray-500">{toDisplayDate(transaction.tanggal)}</p>
                  <p className="mt-1 break-all font-mono text-xs font-semibold text-gray-900">
                    {transaction.transactionId}
                  </p>
                  {transaction.orderNoGenerated && (
                    <span className="mt-1 inline-flex rounded bg-gray-100 px-1.5 py-0.5 text-[10px] text-gray-500">
                      Nomor otomatis
                    </span>
                  )}
                </div>
                <span
                  className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium ${
                    CHANNEL_STYLES[transaction.kanal] || 'bg-gray-100 text-gray-600'
                  }`}
                >
                  {transaction.kanal}
                </span>
              </div>

              <p className="mt-3 line-clamp-2 text-sm font-medium text-gray-800">
                {transaction.ringkasanProduk || 'Tidak ada ringkasan produk'}
              </p>

              <div className="mt-3 grid grid-cols-3 gap-2 rounded-lg bg-[#FAF9F6] p-3">
                <div>
                  <p className="text-[10px] text-gray-500">Item</p>
                  <p className="mt-1 text-sm font-semibold text-gray-900">{transaction.jumlahItem}</p>
                </div>
                <div>
                  <p className="text-[10px] text-gray-500">Qty</p>
                  <p className="mt-1 text-sm font-semibold text-gray-900">{transaction.totalQty}</p>
                </div>
                <div>
                  <p className="text-[10px] text-gray-500">Sumber</p>
                  <p className="mt-1 text-sm font-semibold text-gray-900">
                    {transaction.batchId ? 'Import' : 'Manual'}
                  </p>
                </div>
              </div>

              <div className="mt-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[10px] text-gray-500">Total transaksi</p>
                  <p className="truncate text-base font-bold text-gray-900">
                    {formatRupiah(transaction.totalRevenue)}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={loadingDetail}
                  onClick={() => openDetail(transaction.transactionId)}
                  className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                >
                  <Eye size={14} /> Detail
                </button>
              </div>
            </article>
          ))
        )}
      </div>

      {/* Pagination */}
      <div className="mt-4 flex flex-col gap-3 text-xs text-gray-500 md:flex-row md:items-center md:justify-between">
        <span>
          Showing {total === 0 ? 0 : start + 1}-{start + transactions.length} of {total}{' '}
          Transactions
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={currentPage === 1}
            onClick={() => onPageChange(currentPage - 1)}
            className="rounded-lg border border-gray-200 px-3 py-1 disabled:opacity-40"
          >
            Previous
          </button>
          <span className="px-2 font-medium text-gray-700">
            Halaman {currentPage} dari {totalPages}
          </span>
          <button
            type="button"
            disabled={currentPage >= totalPages}
            onClick={() => onPageChange(currentPage + 1)}
            className="rounded-lg border border-gray-200 px-3 py-1 disabled:opacity-40"
          >
            Next
          </button>
        </div>
      </div>

      {/* Modal Detail Transaksi */}
      {selectedDetail && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-4">
          <button
            type="button"
            aria-label="Tutup detail transaksi"
            className="absolute inset-0 bg-black/40"
            onClick={() => setSelectedDetail(null)}
          />
          <div role="dialog" aria-modal="true" aria-label="Detail transaksi" className="relative flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
            <div className="flex items-center justify-between gap-3 border-b border-gray-100 p-4 sm:p-5">
              <div className="min-w-0">
                <h3 className="break-all font-mono text-sm font-bold text-gray-900 sm:text-base">
                  {selectedDetail.transactionId}
                </h3>
                <p className="text-xs text-gray-500">
                  {toDisplayDate(selectedDetail.tanggal)} • Kanal: {selectedDetail.kanal}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDetail(null)}
                aria-label="Tutup detail transaksi"
                className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-gray-400 hover:bg-gray-100"
              >
                <X size={18} />
              </button>
            </div>
            <div className="flex-1 overflow-auto p-3 sm:p-5">
              <div className="space-y-2 sm:hidden">
                {(selectedDetail.items || []).map((item) => <article key={item.itemId} className="min-w-0 rounded-xl border border-gray-100 bg-[#FAF9F6] p-3 text-xs">
                  <p className="break-words font-semibold text-gray-900">{item.namaProduk}</p><p className="mt-0.5 break-all font-mono text-[10px] text-gray-500">{item.sku}</p>
                  <dl className="mt-3 grid grid-cols-2 gap-2 border-t border-gray-200 pt-3"><div><dt className="text-gray-500">Qty</dt><dd className="font-medium">{item.qty} {item.satuanStok}</dd></div><div><dt className="text-gray-500">Harga</dt><dd className="font-medium">{formatRupiah(item.hargaSatuan)}</dd></div><div><dt className="text-gray-500">Diskon</dt><dd className="font-medium">{formatRupiah(item.diskonRp)}</dd></div><div><dt className="text-gray-500">Subtotal</dt><dd className="font-semibold text-gray-900">{formatRupiah(item.revenue)}</dd></div></dl>
                </article>)}
              </div>
              <div className="hidden overflow-x-auto sm:block">
              <table className="w-full min-w-[520px] text-sm">
                <thead>
                  <tr className="border-b border-gray-100 text-left text-xs text-gray-400">
                    <th className="pb-2">Produk</th>
                    <th className="pb-2 text-right">Qty</th>
                    <th className="pb-2 text-right">Harga</th>
                    <th className="pb-2 text-right">Diskon</th>
                    <th className="pb-2 text-right">Subtotal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {(selectedDetail.items || []).map((item) => (
                    <tr key={item.itemId}>
                      <td className="py-3">
                        <p className="font-medium text-gray-900">{item.namaProduk}</p>
                        <p className="font-mono text-[11px] text-gray-400">{item.sku}</p>
                      </td>
                      <td className="py-3 text-right">
                        {item.qty} {item.satuanStok}
                      </td>
                      <td className="py-3 text-right">{formatRupiah(item.hargaSatuan)}</td>
                      <td className="py-3 text-right">{formatRupiah(item.diskonRp)}</td>
                      <td className="py-3 text-right font-semibold text-gray-900">
                        {formatRupiah(item.revenue)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </div>
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-t border-gray-100 bg-[#FAF9F6] px-4 py-3 text-sm sm:px-5">
              <span className="text-gray-500">Total Pendapatan</span>
              <span className="font-bold text-gray-900">
                {formatRupiah(selectedDetail.totalRevenue)}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

TransactionsTable.propTypes = {
  transactions: PropTypes.arrayOf(PropTypes.object).isRequired,
  meta: PropTypes.object,
  isLoading: PropTypes.bool,
  search: PropTypes.string.isRequired,
  onSearchChange: PropTypes.func.isRequired,
  sku: PropTypes.string.isRequired,
  onSkuChange: PropTypes.func.isRequired,
  kanal: PropTypes.string.isRequired,
  onKanalChange: PropTypes.func.isRequired,
  channelOptions: PropTypes.arrayOf(PropTypes.string).isRequired,
  from: PropTypes.string.isRequired,
  onFromChange: PropTypes.func.isRequired,
  to: PropTypes.string.isRequired,
  onToChange: PropTypes.func.isRequired,
  page: PropTypes.number.isRequired,
  onPageChange: PropTypes.func.isRequired,
};

export default TransactionsTable;
