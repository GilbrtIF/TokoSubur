import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import HistoryHeader from '../components/history/HistoryHeader';
import HistoryFilters from '../components/history/HistoryFilters';
import HistoryGroup from '../components/history/HistoryGroup';
import TablePagination from '../components/inventory/TablePagination';
import { fetchStockHistory } from '../services/historyService';

const PAGE_SIZE = 20;
const BOM = String.fromCharCode(0xfeff); // agar Excel membaca UTF-8
const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;

// unduh baris riwayat yang sedang tampil sebagai file CSV
function downloadCsv(groups) {
  const head = ['Tanggal', 'Jam', 'Jenis', 'Produk', 'SKU', 'Stok Sistem', 'Stok Fisik', 'Selisih/Qty', 'Alasan', 'Keterangan'];
  const lines = groups.flatMap((g) =>
    g.items.map((i) => [g.isoDate, g.time, g.type, i.name, i.sku, i.systemStock, i.physicalStock, i.diff, i.reason, i.notes]),
  );
  const csv = [head, ...lines].map((r) => r.map(csvCell).join(',')).join('\n');
  const url = URL.createObjectURL(new Blob([BOM + csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'rekap-riwayat-stok.csv';
  a.click();
  URL.revokeObjectURL(url);
}

function StockHistoryPage() {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [type, setType] = useState('');
  const [page, setPage] = useState(1);

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['stock-history', { from, to, type, page }],
    queryFn: () =>
      fetchStockHistory({ from, to, type, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE }),
    placeholderData: keepPreviousData,
  });

  const groups = data?.groups ?? [];
  const meta = data?.meta ?? { limit: PAGE_SIZE, offset: 0, total: 0 };

  // Filter diubah -> kembali ke halaman pertama.
  const withReset = (setter) => (value) => {
    setter(value);
    setPage(1);
  };

  const reset = () => {
    setFrom('');
    setTo('');
    setType('');
    setPage(1);
  };

  return (
    <div className="mx-auto max-w-6xl">
      <HistoryHeader />
      <HistoryFilters
        from={from} to={to} type={type}
        onFromChange={withReset(setFrom)} onToChange={withReset(setTo)} onTypeChange={withReset(setType)}
        onExport={() => downloadCsv(groups)} onReset={reset} canExport={groups.length > 0}
      />

      {isError ? (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-center text-red-600">
          <p className="font-bold">Gagal memuat riwayat stok</p>
          <p className="text-sm">{error?.message}</p>
        </div>
      ) : isLoading ? (
        <div className="flex h-48 items-center justify-center rounded-2xl border border-gray-100 bg-white">
          <div className="h-8 w-8 animate-spin rounded-full border-b-2 border-gray-900" />
        </div>
      ) : (
        <>
          <div className="flex flex-col">
            {groups.length === 0 && (
              <p className="rounded-2xl border border-gray-100 bg-white py-12 text-center text-sm text-gray-400">
                Tidak ada riwayat untuk filter ini.
              </p>
            )}
            {groups.map((group, index) => (
              <HistoryGroup
                key={group.id}
                date={group.date}
                time={group.time}
                type={group.type}
                items={group.items}
                defaultOpen={index === 0}
              />
            ))}
          </div>
          {meta.total > 0 && (
            <TablePagination
              page={page}
              limit={meta.limit}
              total={meta.total}
              currentCount={groups.length}
              onPageChange={setPage}
              label="aktivitas"
            />
          )}
        </>
      )}
    </div>
  );
}

export default StockHistoryPage;
