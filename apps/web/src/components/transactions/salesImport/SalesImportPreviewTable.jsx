import PropTypes from 'prop-types';
import { formatRupiah, toDisplayDate } from '../../../utils/transactionUtils';
import { IMPORT_STATUS_STYLES } from '../../../utils/salesImportUtils';

function SalesImportPreviewTable({ rows }) {
  if (!rows.length) {
    return (
      <div className="rounded-xl border border-dashed border-gray-200 bg-white p-8 text-center text-sm text-gray-400">
        Tidak ada baris preview untuk ditampilkan.
      </div>
    );
  }

  return (
    <div className="min-w-0">
      {/* MOBILE: cards */}
      <div className="grid max-h-72 grid-cols-1 gap-3 overflow-y-auto md:hidden">
        {rows.map((row) => {
          const status = IMPORT_STATUS_STYLES[row.status] || IMPORT_STATUS_STYLES.baru;
          const StatusIcon = status.Icon;

          return (
            <article
              key={row.rowKey}
              className={`min-w-0 overflow-hidden rounded-xl border border-gray-100 bg-white p-3 ${
                row.status === 'duplikat' ? 'opacity-60' : ''
              }`}
            >
              <div className="flex min-w-0 items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm font-semibold text-gray-900">
                    {row.name || '-'}
                  </p>
                  {row.sku && row.sku !== '-' && (
                    <p className="mt-1 break-all font-mono text-[11px] text-gray-400">
                      {row.sku}
                    </p>
                  )}
                </div>

                <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-[10px] font-semibold ${status.className}`}>
                  <StatusIcon size={12} />
                  {status.label}
                </span>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-lg bg-[#FAF9F6] p-2">
                  <p className="text-[10px] text-gray-400">Tanggal</p>
                  <p className="mt-1 font-medium text-gray-700">
                    {row.date !== '-' ? toDisplayDate(row.date) : '-'}
                  </p>
                </div>
                <div className="rounded-lg bg-[#FAF9F6] p-2">
                  <p className="text-[10px] text-gray-400">Kanal</p>
                  <p className="mt-1 font-medium text-gray-700">{row.kanal || '-'}</p>
                </div>
                <div className="col-span-2 rounded-lg bg-[#FAF9F6] p-2">
                  <p className="text-[10px] text-gray-400">Order ID</p>
                  <p className="mt-1 break-all font-mono text-gray-700">
                    {row.orderNo || '-'}
                  </p>
                </div>
                <div className="col-span-2 rounded-lg bg-[#FAF9F6] p-2">
                  <p className="text-[10px] text-gray-400">Harga</p>
                  <p className="mt-1 font-medium text-gray-700">
                    {row.price ? formatRupiah(row.price) : '-'}
                  </p>
                </div>
                <div className="rounded-lg bg-[#FAF9F6] p-2">
                  <p className="text-[10px] text-gray-400">Qty</p>
                  <p className="mt-1 font-semibold text-gray-800">{row.qty || '-'}</p>
                </div>
                <div className="rounded-lg bg-[#FAF9F6] p-2">
                  <p className="text-[10px] text-gray-400">Total</p>
                  <p className="mt-1 break-words font-semibold text-gray-800">
                    {row.total ? formatRupiah(row.total) : '-'}
                  </p>
                </div>
              </div>

              {row.message && (
                <p className="mt-2 break-words text-xs leading-relaxed text-gray-500">
                  {row.message}
                </p>
              )}
            </article>
          );
        })}
      </div>

      {/* TABLET / DESKTOP: table */}
      <div className="hidden max-h-72 overflow-auto rounded-xl border border-gray-100 md:block">
        <table className="w-full min-w-[700px] text-xs">
          <thead className="sticky top-0 z-10 bg-[#FAF9F6]">
            <tr className="text-left text-[11px] uppercase tracking-wider text-gray-400">
              <th className="p-3 font-semibold">Tanggal</th>
              <th className="p-3 font-semibold">Order ID</th>
              <th className="p-3 font-semibold">Nama Produk</th>
              <th className="p-3 text-right font-semibold">Harga</th>
              <th className="p-3 text-right font-semibold">Qty</th>
              <th className="p-3 text-right font-semibold">Total</th>
              <th className="p-3 font-semibold">Hasil Cek</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const status = IMPORT_STATUS_STYLES[row.status] || IMPORT_STATUS_STYLES.baru;
              const StatusIcon = status.Icon;

              return (
                <tr
                  key={row.rowKey}
                  className={`border-t border-gray-100 ${
                    row.status === 'duplikat' ? 'opacity-50' : ''
                  }`}
                >
                  <td className="whitespace-nowrap p-3">
                    {row.date !== '-' ? toDisplayDate(row.date) : '-'}
                  </td>
                  <td className="p-3 font-mono text-xs">{row.orderNo || '-'}</td>
                  <td className="p-3">
                    <p className="font-medium">{row.name || '-'}</p>
                    {row.sku && row.sku !== '-' && (
                      <p className="font-mono text-[11px] text-gray-400">{row.sku}</p>
                    )}
                  </td>
                  <td className="p-3 text-right">{row.price ? formatRupiah(row.price) : '-'}</td>
                  <td className="p-3 text-right">{row.qty || '-'}</td>
                  <td className="p-3 text-right">
                    {row.total ? formatRupiah(row.total) : '-'}
                  </td>
                  <td className="p-3">
                    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${status.className}`}>
                      <StatusIcon size={12} /> {row.message || status.label}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

SalesImportPreviewTable.propTypes = {
  rows: PropTypes.arrayOf(PropTypes.object).isRequired,
};

export default SalesImportPreviewTable;
