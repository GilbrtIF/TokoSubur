import { useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { AlertCircle, ArrowLeft, Check, FileSpreadsheet, Info, Trash2, UploadCloud, X } from 'lucide-react';
import { previewMarketplaceMetrics, commitMarketplaceMetrics } from '../../services/marketplaceMetricsService';

const GUIDE = [
  ['Periode Mulai', 'Tanggal awal bulan laporan, format YYYY-MM-DD.', '2026-11-01', true],
  ['Periode Akhir', 'Tanggal akhir bulan laporan, di bulan yang sama dengan Periode Mulai.', '2026-11-30', true],
  ['SKU / Nama Produk', 'Kode SKU (paling aman) atau nama produk seperti di katalog toko.', 'MKP1 atau MKP Pak Tani', true],
  ['Impresi', 'Berapa kali produk tampil ke pembeli. Bilangan bulat, boleh 0.', '3856', true],
  ['Klik / Pengunjung', 'Berapa kali halaman produk dibuka. Bilangan bulat, boleh 0.', '40', true],
  ['Pesanan', 'Jumlah pesanan produk di bulan itu. Bilangan bulat, boleh 0.', '2', true],
  ['Rating (1-5)', 'Rating produk 1 sampai 5. Kosongkan jika belum ada rating.', '4,6', false],
  ['Jumlah Ulasan', 'Jumlah ulasan pembeli. Bilangan bulat.', '12', false],
  ['Harga Tayang (Rp)', 'Disarankan: harga jual di marketplace untuk memilih ukuran jika satu nama dipakai beberapa SKU.', '78168', false],
];
const STATUS = {
  valid: { label: 'Baru', color: 'bg-green-50 text-green-700' },
  duplicate: { label: 'Duplikat', color: 'bg-gray-100 text-gray-600' },
  invalid: { label: 'Tidak valid', color: 'bg-red-50 text-red-700' },
};

function MarketplaceMetricsImportModal({ onClose, onImported }) {
  const inputRef = useRef(null);
  const dialogRef = useRef(null);
  const [file, setFile] = useState(null);
  const [kanal, setKanal] = useState('');
  const [preview, setPreview] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('all');
  const step = preview || result ? 2 : 1;

  useEffect(() => {
    const previous = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialogRef.current?.focus();
    return () => { document.body.style.overflow = overflow; previous?.focus(); };
  }, []);

  const chooseFile = (selected) => {
    if (loading || !selected) return;
    setPreview(null); setResult(null); setError(''); setPage(1); setStatus('all');
    if (!/\.(csv|xlsx|xls)$/i.test(selected.name)) { setFile(null); setError('Format berkas harus CSV, XLSX, atau XLS.'); return; }
    if (selected.size > 10 * 1024 * 1024 || selected.size === 0) { setFile(null); setError(selected.size === 0 ? 'Berkas kosong.' : 'Ukuran berkas maksimal 10 MB.'); return; }
    setFile(selected);
  };
  const run = async () => {
    if (!file || !kanal || loading) return;
    setError(''); setLoading(true);
    try {
      if (!preview) { setPreview(await previewMarketplaceMetrics(file, kanal)); setPage(1); setStatus('all'); }
      else { const saved = await commitMarketplaceMetrics(file, kanal); setResult(saved); onImported(saved); }
    } catch (requestError) { setError(requestError.message); }
    finally { setLoading(false); }
  };
  const rows = preview?.rows?.filter((row) => status === 'all' || row.status === status) ?? [];
  const totalPages = Math.max(1, Math.ceil(rows.length / 10));
  const visible = rows.slice((page - 1) * 10, page * 10);
  const handleKeyDown = (event) => {
    if (event.key === 'Escape' && !loading) onClose();
    if (event.key !== 'Tab') return;
    const nodes = dialogRef.current?.querySelectorAll('button:not(:disabled), select:not(:disabled), summary');
    if (!nodes?.length) { event.preventDefault(); return; }
    const first = nodes[0]; const last = nodes[nodes.length - 1];
    if (event.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  };

  return <div className={`fixed inset-0 z-[100] flex items-center justify-center bg-black/40 ${step === 2 ? 'p-0 sm:p-4' : 'p-3 sm:p-4'}`}>
    <div ref={dialogRef} tabIndex={-1} onKeyDown={handleKeyDown} role="dialog" aria-modal="true" aria-labelledby="metrics-import-title" aria-busy={loading} className={`flex w-full max-w-4xl flex-col overflow-hidden bg-white shadow-xl outline-none ${step === 2 ? 'h-[100dvh] rounded-none pt-[env(safe-area-inset-top)] sm:h-auto sm:max-h-[calc(100dvh-2rem)] sm:rounded-2xl sm:pt-0' : 'max-h-[calc(100dvh-1.5rem)] rounded-2xl'}`}>
      <div className="flex shrink-0 items-start justify-between gap-3 border-b border-gray-100 p-4 sm:p-6">
        <div><h2 id="metrics-import-title" className="text-lg font-bold text-gray-900">Import Metrik Marketplace</h2><p className="mt-1 text-xs text-gray-500">Unggah laporan bulanan, cek hasil baca, lalu simpan ke Sales Analytics.</p></div>
        <button type="button" aria-label="Tutup import metrik" disabled={loading} onClick={onClose} className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-gray-500 hover:bg-gray-100 disabled:opacity-40"><X size={18} /></button>
      </div>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain touch-pan-y p-4 sm:space-y-5 sm:p-6">
        <div className={`grid gap-2 sm:grid-cols-2 ${step === 2 ? 'grid-cols-2' : ''}`}>{[{ n: 1, label: 'Unggah berkas' }, { n: 2, label: 'Cek hasil baca dan simpan' }].map(({ n, label }) => <div key={n} aria-current={step === n ? 'step' : undefined} className={`flex items-center gap-2 rounded-xl border p-3 sm:gap-3 ${step === n ? 'border-gray-300 bg-white' : 'border-transparent bg-[#FAF9F6]'}`}>
          <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${step === n ? 'bg-black text-white' : step > n ? 'bg-[#C6F25E] text-black' : 'bg-gray-200 text-gray-500'}`}>{step > n ? <Check size={13} /> : n}</span>
          <div><p className="text-[10px] font-semibold uppercase tracking-wider text-gray-400">{step === n ? `Langkah ${n} aktif` : step > n ? 'Selesai' : `Langkah ${n}`}</p><p className="text-xs text-gray-800 sm:text-sm">{label}</p></div>
        </div>)}</div>
        {step === 1 && <div className="grid items-start gap-4 md:grid-cols-12">
          <div className="space-y-4 md:col-span-7">
            <label className="block text-xs font-semibold text-gray-800">Marketplace <span className="text-red-500">*</span><select value={kanal} disabled={loading} onChange={(event) => { setKanal(event.target.value); setError(''); }} className="mt-2 min-h-11 w-full rounded-xl border border-gray-200 bg-white px-3 text-sm font-normal"><option value="">Pilih marketplace</option><option>Shopee</option><option>Tokopedia</option><option>TikTok Shop</option></select></label>
            <p className="text-[11px] leading-relaxed text-gray-500">Satu marketplace per unggahan. Kolom Kanal tidak wajib; jika ada, nilainya harus sesuai pilihan di atas.</p>
            {!file ? <div onDragOver={(event) => { event.preventDefault(); if (!loading) setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={(event) => { event.preventDefault(); setDragging(false); chooseFile(event.dataTransfer.files?.[0]); }} className={`flex min-h-[220px] flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed p-6 text-center transition-colors ${dragging ? 'border-black bg-gray-50' : 'border-gray-200'}`}>
              <UploadCloud className="text-gray-500" size={28} /><p className="text-sm font-medium text-gray-800">Tarik &amp; lepas file di sini, atau klik untuk memilih file</p><p className="text-xs text-gray-400">Mendukung .CSV, .XLSX, .XLS (Maks. 10 MB)</p>
              <button type="button" disabled={loading} onClick={() => inputRef.current?.click()} className="mt-3 rounded-full bg-black px-5 py-2.5 text-xs font-semibold text-white hover:bg-gray-800 disabled:opacity-40">Pilih File dari Komputer</button>
            </div> : <div className="rounded-2xl border border-gray-200 p-4"><div className="flex items-center gap-3"><span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-green-50"><FileSpreadsheet className="text-green-600" size={16} /></span><div className="min-w-0 flex-1"><p className="break-all font-mono text-xs font-bold text-gray-900">{file.name}</p><p className="text-[11px] text-gray-400">{(file.size / 1024).toFixed(1)} KB</p></div><button type="button" disabled={loading} onClick={() => inputRef.current?.click()} className="rounded-full border border-gray-200 px-3 py-2 text-xs disabled:opacity-40">Ganti</button><button type="button" disabled={loading} onClick={() => { setFile(null); setError(''); }} aria-label="Hapus file" className="rounded-lg bg-red-50 p-2 text-red-500 disabled:opacity-40"><Trash2 size={14} /></button></div><p role="status" className="mt-4 text-[11px] text-gray-500">{loading ? 'Membaca dan memvalidasi data...' : 'Berkas siap diperiksa'}</p></div>}
            <input ref={inputRef} type="file" accept=".csv,.xlsx,.xls" disabled={loading} className="hidden" onChange={(event) => { chooseFile(event.target.files?.[0]); event.target.value = ''; }} />
          </div>
          <div className="rounded-2xl border border-gray-100 p-4 md:col-span-5"><p className="mb-3 flex items-center gap-2 text-xs font-bold text-gray-900"><Info size={14} />Panduan Format Kolom</p><div className="space-y-1.5">{GUIDE.map(([name, description, example, required]) => <div key={name} className="rounded-lg bg-[#FAF9F6] px-2.5 py-2"><div className="flex items-start justify-between gap-2"><p className="font-mono text-xs font-bold text-gray-900">{name}</p><span className={`shrink-0 text-[10px] font-bold ${required ? 'text-red-500' : 'text-gray-400'}`}>{required ? 'WAJIB' : 'OPSIONAL'}</span></div><p className="mt-1 text-[11px] leading-relaxed text-gray-500">{description}</p><p className="mt-1 text-[10px] text-gray-400">Contoh: {example}</p></div>)}</div></div>
        </div>}
        {preview && !result && <>
          <p className="break-all text-xs text-gray-500"><strong className="font-mono text-gray-900">{file.name}</strong> / {kanal} / {preview.total} baris dibaca</p>
          <div className="grid grid-cols-3 gap-2 text-xs font-medium sm:flex sm:flex-wrap">
            {[[preview.valid, 'baris baru', 'bg-green-50 text-green-700'], [preview.duplicate, 'duplikat dilewati', 'bg-gray-100 text-gray-600'], [preview.invalid, 'baris tidak valid', 'bg-red-50 text-red-600']].map(([count, label, color]) => <span key={label} className={`min-w-0 rounded-xl px-2 py-3 text-center sm:rounded-full sm:px-3 sm:py-1 sm:text-left ${color}`}><strong className="block break-all text-lg sm:inline sm:text-xs sm:font-medium">{count}</strong><span className="mt-1 block text-[11px] leading-snug sm:mt-0 sm:inline sm:text-xs"> <span>{label}</span></span></span>)}
          </div>
          {preview.skippedSheets?.length > 0 && <p className="break-words text-xs text-gray-500">Sheet dilewati: {preview.skippedSheets.join(', ')}.</p>}
          <div className="flex justify-end"><select value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }} aria-label="Filter status preview" className="min-h-11 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm sm:min-h-10 sm:w-auto sm:px-2 sm:text-xs"><option value="all">Semua baris</option><option value="valid">Baru</option><option value="duplicate">Duplikat</option><option value="invalid">Tidak valid</option></select></div>
          <div className="space-y-3 sm:hidden">
            {visible.map((row, index) => <article key={`${row.sheet}-${row.rowNumber}-${index}`} className="min-w-0 rounded-xl border border-gray-200 bg-white p-3.5 [overflow-wrap:anywhere]">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 text-xs leading-relaxed text-gray-500">{row.sheet && <p>{row.sheet}</p>}<p>Baris {row.rowNumber}</p></div>
                <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${STATUS[row.status]?.color}`}>{STATUS[row.status]?.label}</span>
              </div>
              <h3 className="mt-3 text-sm font-semibold leading-relaxed text-gray-900">{row.identifier || '-'}</h3>
              <p className="mt-1 text-xs text-gray-500">SKU: {row.sku || '-'}</p>
              <p className="mt-1 text-xs text-gray-500">Periode: {row.periode || '-'}</p>
              <dl className="mt-3 grid grid-cols-3 gap-2 rounded-lg bg-[#FAF9F6] p-3">
                {[['Impresi', row.impresi], ['Klik', row.klik], ['Pesanan', row.pesanan]].map(([label, value]) => <div key={label} className="min-w-0"><dt className="text-[11px] text-gray-500">{label}</dt><dd className="mt-1 text-sm font-semibold tabular-nums text-gray-900">{value == null ? '-' : Number(value).toLocaleString('id-ID')}</dd></div>)}
              </dl>
              {row.reason && <p className="mt-3 text-xs leading-relaxed text-gray-600">{row.reason}</p>}
              {row.warnings?.map((warning, i) => <p key={i} className="mt-2 rounded-lg bg-amber-50 p-2 text-xs leading-relaxed text-amber-800">{warning.message}</p>)}
            </article>)}
          </div>
          <div className="hidden overflow-x-auto rounded-xl border border-gray-100 sm:block"><table className="w-full min-w-[680px] text-left text-xs"><thead><tr className="bg-[#FAF9F6] text-[10px] uppercase tracking-wider text-gray-400">{['Baris', 'Periode', 'Produk / SKU', 'Impresi', 'Klik', 'Pesanan', 'Hasil Cek'].map((label) => <th key={label} className="p-3 font-semibold">{label}</th>)}</tr></thead><tbody className="divide-y divide-gray-100">{visible.map((row, index) => <tr key={`${row.sheet}-${row.rowNumber}-${index}`} className={row.status === 'duplicate' ? 'bg-gray-50/50 opacity-60' : ''}>
            <td className="p-3 text-gray-500">{row.sheet && <span className="block">{row.sheet}</span>}{row.rowNumber}</td><td className="p-3">{row.periode || '-'}</td><td className="p-3"><strong className="block">{row.identifier || '-'}</strong><span className="text-[10px] text-gray-400">{row.sku}</span></td>{[row.impresi, row.klik, row.pesanan].map((value, i) => <td key={i} className="p-3">{value == null ? '-' : Number(value).toLocaleString('id-ID')}</td>)}<td className="p-3"><span className={`inline-block rounded-full px-2.5 py-1 font-semibold ${STATUS[row.status]?.color}`}>{STATUS[row.status]?.label}</span>{row.reason && <p className="mt-1 text-[11px] text-gray-500">{row.reason}</p>}{row.warnings?.map((warning, i) => <p key={i} className="mt-1 text-[11px] text-amber-700">{warning.message}</p>)}</td>
          </tr>)}</tbody></table></div>
          {visible.length === 0 && <p role="status" className="rounded-xl border border-gray-100 p-5 text-center text-xs text-gray-500">Tidak ada baris untuk filter ini.</p>}
          <div className="flex flex-col gap-3 text-xs text-gray-500 sm:flex-row sm:items-center sm:justify-between"><span>{rows.length} baris</span><div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 sm:flex sm:gap-2"><button type="button" disabled={page === 1} onClick={() => setPage(page - 1)} className="min-h-11 rounded-lg border px-3 disabled:opacity-40 sm:min-h-10">Sebelumnya</button><span aria-live="polite">{page}/{totalPages}</span><button type="button" disabled={page === totalPages} onClick={() => setPage(page + 1)} className="min-h-11 rounded-lg border px-3 disabled:opacity-40 sm:min-h-10">Berikutnya</button></div></div>
          {preview.valid === 0 && <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">Tidak ada baris baru yang dapat disimpan. Periksa alasan pada hasil baca atau unggah berkas lain.</p>}
        </>}
        {result && <div role="status" className="rounded-xl border border-green-200 bg-green-50 p-4 text-sm leading-relaxed text-green-800 [overflow-wrap:anywhere]"><p className="font-semibold">Import selesai</p><p className="mt-1">{result.inserted} baris disimpan, {result.duplicate} duplikat dilewati, {result.invalid} tidak valid.</p>{result.rejected?.length > 0 && <details className="mt-3 text-xs"><summary className="cursor-pointer py-3 sm:py-0">Lihat baris yang dilewati</summary><ul className="mt-2 space-y-2">{result.rejected.map((row, i) => <li key={i}>{row.sheet} / Baris {row.rowNumber}: {row.reason}</li>)}</ul></details>}</div>}
        {error && <p role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700"><AlertCircle size={16} className="shrink-0" />{error}</p>}
      </div>
      <div className={`flex shrink-0 flex-col-reverse items-center justify-between gap-3 border-t border-gray-100 bg-white p-4 sm:flex-row ${step === 2 ? 'pb-[max(1rem,env(safe-area-inset-bottom))] [&>button]:min-h-11 sm:pb-4 sm:[&>button]:min-h-0' : ''}`}>
        <button type="button" disabled={loading} onClick={preview && !result ? () => { setPreview(null); setError(''); } : onClose} className="flex w-full items-center justify-center gap-2 rounded-full border border-gray-200 px-5 py-2.5 text-xs font-medium text-gray-700 disabled:opacity-40 sm:w-auto"><ArrowLeft size={14} />{result ? 'Tutup' : preview ? 'Kembali ke Unggah Berkas' : 'Kembali ke Sales Analytics'}</button>
        {!result && <button type="button" disabled={loading || !file || !kanal || (preview && preview.valid === 0)} onClick={run} className="flex w-full items-center justify-center gap-2 rounded-full bg-black px-6 py-2.5 text-xs font-semibold text-white hover:bg-gray-800 disabled:bg-gray-300 sm:w-auto">{loading ? preview ? 'Menyimpan...' : 'Memeriksa...' : preview ? `Simpan ${preview.valid} Baris Valid` : 'Lanjut ke Cek Hasil Baca'}{preview && <Check size={16} className="rounded-full bg-[#C6F25E] p-0.5 text-black" />}</button>}
      </div>
    </div>
  </div>;
}
MarketplaceMetricsImportModal.propTypes = { onClose: PropTypes.func.isRequired, onImported: PropTypes.func.isRequired };
export default MarketplaceMetricsImportModal;
