import { useMemo, useState } from 'react';
import HistoryHeader from '../components/history/HistoryHeader';
import HistoryFilters from '../components/history/HistoryFilters';
import HistoryGroup from '../components/history/HistoryGroup';
import { mockHistoryData } from '../utils/mockHistory';

const BOM = String.fromCharCode(0xfeff); // agar Excel membaca UTF-8
const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;

// unduh baris riwayat yang sedang tampil sebagai file CSV
function downloadCsv(groups) {
  const head = ['Tanggal', 'Jam', 'Jenis', 'Produk', 'SKU', 'Stok Sistem', 'Stok Fisik', 'Selisih', 'Alasan', 'Keterangan'];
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

  // ganti mockHistoryData dengan data dari GET /api/stocks/history
  const groups = useMemo(
    () => mockHistoryData.filter((g) => (!from || g.isoDate >= from) && (!to || g.isoDate <= to) && (!type || g.type === type)),
    [from, to, type],
  );

  const reset = () => { setFrom(''); setTo(''); setType(''); };

  return (
    <div className="mx-auto max-w-6xl">
      <HistoryHeader />
      <HistoryFilters
        from={from} to={to} type={type}
        onFromChange={setFrom} onToChange={setTo} onTypeChange={setType}
        onExport={() => downloadCsv(groups)} onReset={reset} canExport={groups.length > 0}
      />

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
    </div>
  );
}

export default StockHistoryPage;