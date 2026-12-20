import StatusBadge from './StatusBadge';
import PropTypes from 'prop-types';

const formatDaysLeft = (days) =>
  days === null || days === undefined ? '-' : `${days} hari`;

const formatCatatanOpname = (item) => {
  if (!item.tanggalOpname) return null;
  const tanggal = new Date(item.tanggalOpname).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const sistem =
    item.systemStockAtOpname === null || item.systemStockAtOpname === undefined
      ? ''
      : ` · sistem ${item.systemStockAtOpname}`;
  return `opname ${tanggal}${sistem}`;
};

function InventoryTable({ data }) {
  if (data.length === 0) {
    return (
      <div className="rounded-2xl border border-gray-100 bg-white p-12 text-center">
        <p className="font-medium text-gray-500">Tidak ada produk yang cocok.</p>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-[0_2px_10px_rgb(0,0,0,0.02)]">
      {/* ================= Tampilan Desktop ================= */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-left text-sm text-gray-600">
          <thead className="border-b border-gray-100 bg-[#FAF9F6] text-xs font-semibold uppercase text-gray-400">
            <tr>
              <th className="px-6 py-4">Nama Produk</th>
              <th className="px-4 py-4 text-center">Stok Sistem</th>
              <th title="Hasil hitung langsung di gudang pada opname terakhir." className="px-4 py-4 text-center">Stok Fisik</th>
              <th title="Stok fisik dikurangi stok sistem pada tanggal opname terakhir. Tidak berubah sampai ada opname berikutnya." className="px-4 py-4 text-center">Selisih Opname</th>
              <th className="px-4 py-4 text-center">Stok Cukup</th>
              <th title="Rata-rata penjualan harian 90 hari terakhir × lead time + stok pengaman dari pengaturan pemesanan ulang; dibulatkan ke atas." className="max-w-36 px-4 py-4 text-center leading-tight">Ambang Batas</th>
              <th className="px-6 py-4">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-50">
            {data.map((item) => {
              const isNegativeDiff = typeof item.diff === 'number' && item.diff < 0;

              return (
                <tr key={item.id} className="hover:bg-gray-50/50">
                  <td className="px-6 py-4">
                    <p className="font-semibold text-gray-900">{item.name}</p>
                    <p className="text-[10px] uppercase tracking-wider text-gray-400">
                      {item.id}
                    </p>
                  </td>
                  <td className="px-4 py-4 text-center">{item.systemStock}</td>
                  <td className="px-4 py-4 text-center">
                    {item.physicalStock}
                    {item.tanggalOpname && (
                      <p className="text-[10px] font-normal text-gray-400">
                        {formatCatatanOpname(item)}
                      </p>
                    )}
                  </td>
                  <td
                    className={`px-4 py-4 text-center font-medium ${
                      isNegativeDiff ? 'text-red-500' : 'text-gray-400'
                    }`}
                  >
                    {item.diff}
                  </td>
                  <td className="px-4 py-4 text-center text-xs text-gray-500">
                    {formatDaysLeft(item.daysLeft)}
                  </td>
                  <td className="px-4 py-4 text-center">{item.ambangBatas}</td>
                  <td className="px-6 py-4">
                    <StatusBadge status={item.status} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* ================= Tampilan Mobile (Card List) ================= */}
      <div className="flex flex-col gap-3 bg-[#FAF9F6] p-2 sm:p-4 md:hidden">
        {data.map((item) => {
          const isNegativeDiff = typeof item.diff === 'number' && item.diff < 0;

          return (
            <div 
              key={item.id} 
              className="flex min-w-0 flex-col gap-4 rounded-2xl border border-gray-100 bg-white p-3 shadow-sm sm:p-4"
            >
              {/* Header Card: Nama dan SKU */}
              <div className="min-w-0">
                <p className="break-words text-sm font-bold text-gray-900 sm:text-base">{item.name}</p>
                <p className="mt-0.5 text-[11px] font-medium uppercase tracking-wider text-gray-400">
                  {item.id}
                </p>
              </div>

              {/* Ringkasan stok tetap terbaca pada layar sempit. */}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                <div className="min-w-0 rounded-lg bg-[#FAF9F6] p-2">
                  <p className="mb-1 text-[10px] text-gray-400">Stok Sistem</p>
                  <p className="text-sm font-bold text-gray-900">
                    {item.systemStock}{' '}
                    <span className="text-[10px] font-medium text-gray-500">
                      {/* Fallback ke 'sak' jika unit tidak tersedia di props */}
                      {item.unit || item.satuanStok || 'sak'}
                    </span>
                  </p>
                </div>
                <div className="min-w-0 rounded-lg bg-[#FAF9F6] p-2">
                  <p className="mb-1 text-[10px] text-gray-400">Stok Fisik</p>
                  <p className="text-sm font-bold text-gray-900">{item.physicalStock}</p>
                  {item.tanggalOpname && (
                    <p className="mt-0.5 text-[10px] text-gray-400">
                      {formatCatatanOpname(item)}
                    </p>
                  )}
                </div>
                <div className="min-w-0 rounded-lg bg-[#FAF9F6] p-2">
                  <p className="mb-1 text-[10px] text-gray-400">Selisih Opname</p>
                  <p
                    className={`text-sm font-bold ${
                      isNegativeDiff ? 'text-red-500' : 'text-gray-900'
                    }`}
                  >
                    {item.diff}
                  </p>
                </div>
                <div className="min-w-0 rounded-lg bg-[#FAF9F6] p-2">
                  <p className="mb-1 text-[10px] text-gray-400">Stok Cukup</p>
                  <p className="text-sm font-bold text-gray-900">{formatDaysLeft(item.daysLeft)}</p>
                </div>
                <div className="min-w-0 rounded-lg bg-[#FAF9F6] p-2">
                  <p className="mb-1 text-[10px] leading-tight text-gray-500">Ambang Batas</p>
                  <p className="text-sm font-bold text-gray-900">{item.ambangBatas}</p>
                </div>
                <div className="min-w-0 rounded-lg bg-[#FAF9F6] p-2">
                  <p className="mb-1 text-[10px] text-gray-400">Status</p>
                  <StatusBadge status={item.status} />
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

InventoryTable.propTypes = {
  data: PropTypes.arrayOf(PropTypes.object).isRequired,
};

export default InventoryTable;
