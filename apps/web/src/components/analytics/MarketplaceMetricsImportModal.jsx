import { useState } from 'react';
import PropTypes from 'prop-types';
import { FileSpreadsheet, Upload, X } from 'lucide-react';
import { previewMarketplaceMetrics, commitMarketplaceMetrics } from '../../services/marketplaceMetricsService';

const MAX_BYTES = 10 * 1024 * 1024;
const PAGE_SIZE = 10;

function MarketplaceMetricsImportModal({ onClose, onImported }) {
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('all');

  const chooseFile = (event) => {
    const selected = event.target.files?.[0];
    setPreview(null); setResult(null); setError(''); setPage(1); setStatus('all');
    if (!selected) { setFile(null); return; }
    if (!/\.(csv|xlsx|xls)$/i.test(selected.name)) { setFile(null); setError('Format berkas harus CSV, XLSX, atau XLS.'); return; }
    if (selected.size > MAX_BYTES) { setFile(null); setError('Ukuran berkas maksimal 10 MB.'); return; }
    setFile(selected);
  };

  const run = async (action) => {
    if (!file || loading) return;
    setError(''); setLoading(true);
    try {
      if (action === 'preview') { setPreview(await previewMarketplaceMetrics(file)); setPage(1); }
      else { const saved = await commitMarketplaceMetrics(file); setResult(saved); onImported(saved); }
    } catch (requestError) { setError(requestError.message); }
    finally { setLoading(false); }
  };

  const rows = preview?.rows?.filter((row) => status === 'all' || row.status === status) ?? [];
  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const visible = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 p-3 sm:p-4">
    <div role="dialog" aria-modal="true" aria-labelledby="metrics-import-title" className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
      <div className="flex items-start justify-between gap-3 border-b border-gray-100 p-4 sm:p-5"><div><h2 id="metrics-import-title" className="text-lg font-bold text-gray-900">Import Metrik Marketplace</h2><p className="mt-1 text-xs text-gray-500">Periksa data sebelum menyimpan metrik ke Sales Analytics.</p></div><button type="button" aria-label="Tutup import metrik" disabled={loading} onClick={onClose} className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-gray-500 hover:bg-gray-100"><X size={18} /></button></div>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
        {!preview && !result && <><label className="flex cursor-pointer flex-col items-center rounded-xl border-2 border-dashed border-gray-200 bg-gray-50 p-5 text-center hover:border-[#A3CC45]"><FileSpreadsheet size={28} className="text-gray-400" /><span className="mt-2 text-sm font-semibold text-gray-800">Pilih file metrik</span><span className="mt-1 text-xs text-gray-500">CSV, XLSX, atau XLS · maksimal 10 MB. Workbook dapat memiliki beberapa sheet marketplace.</span><input type="file" accept=".csv,.xlsx,.xls" onChange={chooseFile} className="sr-only" /></label>{file && <p className="break-all rounded-lg bg-[#FAF9F6] p-3 text-xs text-gray-700">{file.name} · {(file.size / 1024).toFixed(1)} KB</p>}<p className="text-xs leading-relaxed text-gray-500">Kolom wajib: Periode Mulai, Periode Akhir, Kanal, SKU / Nama Produk, Impresi, Klik / Pengunjung, dan Pesanan. Nama produk dicocokkan dengan katalog dan mapping yang tersedia.</p></>}
        {preview && !result && <><div className="grid grid-cols-2 gap-2 text-center text-xs sm:grid-cols-4"><span className="rounded-lg bg-gray-100 p-2">{preview.total} terbaca</span><span className="rounded-lg bg-green-100 p-2 text-green-700">{preview.valid} baru</span><span className="rounded-lg bg-amber-100 p-2 text-amber-700">{preview.duplicate} duplikat</span><span className="rounded-lg bg-red-100 p-2 text-red-700">{preview.invalid} tidak valid</span></div><div className="flex flex-wrap items-center justify-between gap-2"><p className="break-all text-xs text-gray-600">{file.name}</p><select value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }} aria-label="Filter status preview" className="min-h-10 rounded-lg border border-gray-200 px-2 text-xs"><option value="all">Semua baris</option><option value="valid">Baru</option><option value="duplicate">Duplikat</option><option value="invalid">Tidak valid</option></select></div><div className="space-y-2 sm:hidden">{visible.map((row, index) => <article key={`${row.sheet}-${row.rowNumber}-${index}`} className="rounded-xl border border-gray-100 bg-gray-50 p-3 text-xs"><p className="font-semibold text-gray-900">{row.identifier || 'Produk tidak tersedia'}</p><p className="mt-1 text-gray-500">{row.sheet ? `${row.sheet} · ` : ''}Baris {row.rowNumber} · {row.periode || 'Periode tidak valid'} · {row.kanal || 'Kanal tidak valid'}</p><p className="mt-2">{row.status === 'valid' ? 'Baru' : row.status === 'duplicate' ? 'Duplikat' : 'Tidak valid'}{row.reason ? `: ${row.reason}` : ''}</p></article>)}</div><div className="hidden overflow-x-auto rounded-xl border border-gray-100 sm:block"><table className="w-full min-w-[540px] text-left text-xs"><thead className="bg-gray-50 text-gray-500"><tr><th className="p-2">Baris</th><th className="p-2">Periode</th><th className="p-2">Kanal</th><th className="p-2">Produk / SKU</th><th className="p-2">Status / Alasan</th></tr></thead><tbody>{visible.map((row, index) => <tr key={`${row.sheet}-${row.rowNumber}-${index}`} className="border-t border-gray-100"><td className="p-2">{row.sheet ? `${row.sheet} · ` : ''}{row.rowNumber}</td><td className="p-2">{row.periode || '—'}</td><td className="p-2">{row.kanal || '—'}</td><td className="p-2">{row.identifier || '—'}{row.sku && row.sku !== row.identifier ? ` · ${row.sku}` : ''}</td><td className="p-2"><strong className={row.status === 'valid' ? 'text-green-700' : row.status === 'duplicate' ? 'text-amber-700' : 'text-red-700'}>{row.status === 'valid' ? 'Baru' : row.status === 'duplicate' ? 'Duplikat' : 'Tidak valid'}</strong>{row.reason && <span className="block text-gray-500">{row.reason}</span>}</td></tr>)}</tbody></table></div><div className="flex items-center justify-between text-xs text-gray-500"><span>{rows.length} baris ditampilkan</span><div className="flex items-center gap-2"><button type="button" disabled={page === 1} onClick={() => setPage(page - 1)} className="min-h-10 rounded-lg border px-3 disabled:opacity-40">‹</button><span>{page}/{totalPages}</span><button type="button" disabled={page === totalPages} onClick={() => setPage(page + 1)} className="min-h-10 rounded-lg border px-3 disabled:opacity-40">›</button></div></div></>}
        {result && <div role="status" className="rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-800"><p className="font-semibold">Import selesai</p><p className="mt-1">{result.total} baris diproses · {result.inserted} disimpan · {result.duplicate} duplikat dilewati · {result.invalid} tidak valid.</p>{result.rejected?.length > 0 && <details className="mt-3 text-xs"><summary className="cursor-pointer font-semibold">Lihat alasan {result.rejected.length} baris dilewati</summary><ul className="mt-2 max-h-48 space-y-1 overflow-y-auto">{result.rejected.map((row, index) => <li key={`${row.sheet}-${row.rowNumber}-${index}`}>{row.sheet ? `${row.sheet} · ` : ''}Baris {row.rowNumber}: {row.reason}</li>)}</ul></details>}</div>}
        {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">{error}</p>}
      </div>
      <div className="flex flex-wrap justify-end gap-2 border-t border-gray-100 p-4 sm:p-5"><button type="button" disabled={loading} onClick={onClose} className="min-h-11 rounded-full border border-gray-200 px-4 text-xs font-semibold text-gray-600">{result ? 'Tutup' : 'Batal'}</button>{!result && (preview ? <><button type="button" disabled={loading} onClick={() => { setPreview(null); setError(''); }} className="min-h-11 rounded-full border border-gray-200 px-4 text-xs font-semibold text-gray-600">Pilih ulang</button><button type="button" disabled={loading || preview.valid === 0} onClick={() => run('commit')} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-black px-4 text-xs font-semibold text-white disabled:opacity-40"><Upload size={14} />{loading ? 'Menyimpan...' : `Simpan ${preview.valid} baris`}</button></> : <button type="button" disabled={loading || !file} onClick={() => run('preview')} className="min-h-11 rounded-full bg-black px-4 text-xs font-semibold text-white disabled:opacity-40">{loading ? 'Memeriksa...' : 'Lihat Preview'}</button>)}</div>
    </div>
  </div>;
}

MarketplaceMetricsImportModal.propTypes = { onClose: PropTypes.func.isRequired, onImported: PropTypes.func.isRequired };
export default MarketplaceMetricsImportModal;
