import { useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { ArrowLeft, ArrowRight, Check, FileSpreadsheet, Loader2, Trash2, Upload } from 'lucide-react';
import { previewSalesFile, saveSalesImport } from '../../services/salesImportService';
import { CHANNELS, formatRupiah, guessChannel, toDisplayDate } from '../../utils/transactionUtils';

const MAX_MB = 10;
const ALLOWED = ['.csv', '.xlsx', '.xls'];
const COLUMN_GUIDE = [
  { name: 'NO', note: 'Nomor urut baris', required: false },
  { name: 'TANGGAL PESANAN MASUK', note: 'Format ISO YYYY-MM-DD (Contoh: 2025-02-28)', required: true },
  { name: 'NO ORDER', note: 'Nomor pesanan dari platform', required: true },
  { name: 'DAERAH', note: 'Kota/kabupaten atau provinsi tujuan pengiriman', required: false },
  { name: 'NO HP', note: 'Nomor HP pembeli', required: false },
];

const formatSize = (bytes) =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

function Stepper({ step }) {
  const items = [
    { n: 1, label: 'Unggah berkas' },
    { n: 2, label: 'Cek hasil baca dan simpan' },
  ];
  return (
    <div className="mb-5 grid gap-3 md:grid-cols-2">
      {items.map(({ n, label }) => {
        const active = step === n;
        const done = step > n;
        return (
          <div key={n} className={`flex items-center gap-3 rounded-xl border p-3 ${active ? 'border-gray-200 bg-white' : 'border-transparent bg-[#FAF9F6]'}`}>
            <span className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold ${active ? 'bg-black text-white' : done ? 'bg-[#C6F25E] text-black' : 'bg-gray-200 text-gray-500'}`}>
              {done ? <Check size={13} /> : n}
            </span>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-400">
                {active ? `Langkah ${n} aktif` : done ? 'Selesai' : `Langkah ${n}`}
              </p>
              <p className="text-sm text-gray-800">{label}</p>
            </div>
          </div>
        );
      })}
    </div>
  );
}

Stepper.propTypes = { step: PropTypes.number.isRequired };

function SalesImportTab({ onClose, onSave }) {
  const inputRef = useRef(null);
  const [step, setStep] = useState(1);
  const [file, setFile] = useState(null);
  const [channel, setChannel] = useState('');
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [dragging, setDragging] = useState(false);

  const chooseFile = (selected) => {
    if (!selected) return;
    const ext = selected.name.slice(selected.name.lastIndexOf('.')).toLowerCase();
    if (!ALLOWED.includes(ext)) {
      setError('Format file harus CSV atau Excel (.csv, .xlsx, .xls).');
      return;
    }
    if (selected.size > MAX_MB * 1024 * 1024) {
      setError(`Ukuran file maksimal ${MAX_MB} MB.`);
      return;
    }
    setError('');
    setFile(selected);
    setChannel(guessChannel(selected.name));
  };

  const removeFile = () => {
    setFile(null);
    setError('');
    if (inputRef.current) inputRef.current.value = '';
  };

  const goPreview = async () => {
    setLoading(true);
    setError('');
    try {
      setPreview(await previewSalesFile(file));
      setStep(2);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    setLoading(true);
    setError('');
    try {
      await saveSalesImport({ file, channel });
      const type = channel === 'Offline' ? 'Offline' : 'Online';
      const rows = preview.rows
        .filter((r) => r.status === 'baru')
        .map((r) => ({ ...r, channel, type, total: r.price * r.qty, source: 'Import' }));
      onSave(rows);
    } catch (err) {
      setError(err.message);
      setLoading(false);
    }
  };

  return (
    <>
      <div className="flex-1 overflow-y-auto p-6">
        <Stepper step={step} />

        {step === 1 && (
          <div className="grid gap-4 md:grid-cols-2">
            {!file ? (
              <div
                onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => { e.preventDefault(); setDragging(false); chooseFile(e.dataTransfer.files?.[0]); }}
                className={`flex min-h-[260px] flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed p-6 text-center ${dragging ? 'border-black bg-gray-50' : 'border-gray-200'}`}
              >
                <Upload className="text-gray-500" />
                <p className="text-sm font-medium text-gray-800">Tarik &amp; lepas file di sini, atau klik untuk memilih file</p>
                <p className="text-xs text-gray-400">Mendukung .CSV, .XLSX, .XLS hingga {MAX_MB}MB</p>
                <button type="button" onClick={() => inputRef.current?.click()} className="mt-2 flex items-center gap-2 rounded-full bg-black px-4 py-2 text-xs font-medium text-white">
                  <FileSpreadsheet size={14} /> Pilih File dari Komputer
                </button>
              </div>
            ) : (
              <div className="self-start rounded-2xl border border-gray-200 p-4">
                <div className="flex items-center gap-3">
                  <FileSpreadsheet className="text-[#6B8E23]" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-gray-900">{file.name}</p>
                    <p className="text-xs text-gray-400">{formatSize(file.size)}</p>
                  </div>
                  <button type="button" onClick={() => inputRef.current?.click()} className="rounded-full border border-gray-200 px-3 py-1 text-xs">Ganti File</button>
                  <button type="button" onClick={removeFile} aria-label="Hapus file" className="text-red-500"><Trash2 size={16} /></button>
                </div>
                <div className="mt-3 flex items-center justify-between text-xs text-gray-500">
                  <span>Siap dianalisis</span>
                  <span className="font-medium">100% Selesai</span>
                </div>
                <div className="mt-1 h-1.5 rounded-full bg-black" />
              </div>
            )}
            <input ref={inputRef} type="file" accept=".csv,.xlsx,.xls" className="hidden" onChange={(e) => chooseFile(e.target.files?.[0])} />

            <div className="rounded-2xl border border-gray-100 p-4">
              <p className="mb-3 text-sm font-semibold text-gray-800">Panduan Format Kolom</p>
              <ul className="space-y-2">
                {COLUMN_GUIDE.map((c) => (
                  <li key={c.name} className="rounded-lg bg-[#FAF9F6] px-3 py-2">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[11px] font-bold text-gray-800">{c.name}</span>
                      <span className={`text-[10px] font-semibold ${c.required ? 'text-red-500' : 'text-gray-400'}`}>
                        {c.required ? 'WAJIB' : 'OPSIONAL'}
                      </span>
                    </div>
                    <p className="text-[11px] text-gray-500">{c.note}</p>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}

        {step === 2 && preview && (
          <div className="space-y-4">
            <p className="text-sm text-gray-600">
              <span className="font-mono font-bold text-gray-900">{file.name}</span> · {preview.totalRead} baris dibaca
            </p>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-gray-500">Kanal</span>
              {CHANNELS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setChannel(c)}
                  className={`flex items-center gap-1 rounded-full border px-3 py-1 text-xs ${channel === c ? 'border-black bg-black text-white' : 'border-gray-200 text-gray-600'}`}
                >
                  {channel === c && <Check size={12} />} {c}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap gap-2 text-xs font-medium">
              <span className="rounded-full bg-green-100 px-3 py-1 text-green-700">{preview.newCount} baris baru</span>
              <span className="rounded-full bg-gray-100 px-3 py-1 text-gray-600">{preview.duplicateCount} duplikat dilewati</span>
              <span className="rounded-full bg-red-100 px-3 py-1 text-red-600">{preview.errorCount} baris error</span>
            </div>

            <div className="overflow-x-auto rounded-xl border border-gray-100">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wider text-gray-400">
                    <th className="p-3 font-semibold">Tanggal</th>
                    <th className="p-3 font-semibold">Order ID</th>
                    <th className="p-3 font-semibold">Nama Produk</th>
                    <th className="p-3 text-right font-semibold">Harga</th>
                    <th className="p-3 text-right font-semibold">Qty</th>
                    <th className="p-3 text-right font-semibold">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.map((r) => (
                    <tr key={r.orderNo} className={`border-t border-gray-100 ${r.status === 'duplikat' ? 'opacity-40' : ''} ${r.status === 'error' ? 'text-red-600' : ''}`}>
                      <td className="p-3">{toDisplayDate(r.date)}</td>
                      <td className="p-3 font-mono text-xs">{r.orderNo}</td>
                      <td className="p-3">
                        <p className="font-medium">{r.name}</p>
                        <p className="font-mono text-[11px] text-gray-400">{r.sku}</p>
                      </td>
                      <td className="p-3 text-right">{formatRupiah(r.price)}</td>
                      <td className="p-3 text-right">{r.qty}</td>
                      <td className="p-3 text-right">{formatRupiah(r.price * r.qty)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {error && <p className="mt-4 text-sm text-red-500">{error}</p>}
      </div>

      <div className="flex items-center justify-between border-t border-gray-100 p-4">
        {step === 1 ? (
          <button type="button" onClick={onClose} className="flex items-center gap-2 rounded-full border border-gray-200 px-4 py-2 text-xs">
            <ArrowLeft size={14} /> Kembali ke Manajemen Stok
          </button>
        ) : (
          <button type="button" onClick={() => { setStep(1); setPreview(null); }} className="flex items-center gap-2 rounded-full border border-gray-200 px-4 py-2 text-xs">
            <ArrowLeft size={14} /> Ganti file
          </button>
        )}

        {step === 1 ? (
          <button type="button" onClick={goPreview} disabled={!file || loading} className="flex items-center gap-2 rounded-full bg-black px-5 py-2 text-xs font-medium text-white disabled:bg-gray-300">
            {loading ? <Loader2 size={14} className="animate-spin" /> : null} Lanjut ke Cek Hasil Baca <ArrowRight size={14} />
          </button>
        ) : (
          <button type="button" onClick={handleSave} disabled={!channel || loading} className="flex items-center gap-2 rounded-full bg-black px-5 py-2 text-xs font-medium text-white disabled:bg-gray-300">
            {loading ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Simpan Transaksi
          </button>
        )}
      </div>
    </>
  );
}

SalesImportTab.propTypes = {
  onClose: PropTypes.func.isRequired,
  onSave: PropTypes.func.isRequired,
};

export default SalesImportTab;
