import { useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { AlertCircle, ArrowLeft, Check, CheckCircle2, FileSpreadsheet, Info, Trash2, UploadCloud } from 'lucide-react';
import { previewStockFile, saveStockImport, getErrorMessage } from '../../services/stockImportService';

const MAX_MB = 10;
const ALLOWED = ['.csv', '.xlsx', '.xls'];
const COLUMN_GUIDE = [
  { col: 'tanggal', desc: 'Format YYYY-MM-DD (Contoh: 2026-10-31)', required: true },
  { col: 'sku', desc: 'Kode SKU terdaftar (Contoh: PUP-URE-001)', required: true },
  { col: 'jenis', desc: 'Restok, Retur, Rusak, atau Penyesuaian', required: true },
  { col: 'qty', desc: 'Jumlah barang (Contoh: 50)', required: true },
  { col: 'keterangan', desc: 'Catatan tambahan / nomor nota', required: false },
];

const formatSize = (bytes) =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

const RESULT_STYLE = {
  valid: { cls: 'bg-green-50 text-green-700', Icon: CheckCircle2 },
  duplicate: { cls: 'bg-gray-100 text-gray-600', Icon: Info },
  error: { cls: 'bg-red-100 text-red-700', Icon: AlertCircle },
};

function StockImportTab({ onClose, onSuccess }) {
  const inputRef = useRef(null);
  const [step, setStep] = useState(1);
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState('');
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dragging, setDragging] = useState(false);

  const reset = () => {
    setFile(null);
    setPreview(null);
    setError('');
    if (inputRef.current) inputRef.current.value = '';
  };

  const chooseFile = async (selected) => {
    if (!selected) return;
    const ext = selected.name.slice(selected.name.lastIndexOf('.')).toLowerCase();
    if (!ALLOWED.includes(ext)) return setError('Format file harus CSV atau Excel (.csv, .xlsx, .xls).');
    if (selected.size > MAX_MB * 1024 * 1024) return setError(`Ukuran file maksimal ${MAX_MB} MB.`);
    setError('');
    setFile(selected);
    setPreview(null);
    setParsing(true);
    try {
      setPreview(await previewStockFile(selected));
    } catch (err) {
      setError(getErrorMessage(err));
      setFile(null);
    } finally {
      setParsing(false);
    }
    return undefined;
  };

  const handleSave = async () => {
    setSaving(true);
    setError('');
    try {
      const result = await saveStockImport({ file, preview });
      onSuccess?.(result);
      onClose();
    } catch (err) {
      setError(getErrorMessage(err));
      setSaving(false);
    }
  };

  return (
    <>
      <div className="flex-1 space-y-5 overflow-y-auto p-6">
        <div className="grid gap-3 sm:grid-cols-2">
          {[{ n: 1, label: 'Unggah berkas' }, { n: 2, label: 'Cek hasil baca dan simpan' }].map(({ n, label }) => (
            <div key={n} className={`flex items-center gap-3 rounded-xl border p-3 ${step === n ? 'border-gray-300 bg-white' : 'border-transparent bg-[#FAF9F6]'}`}>
              <span className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold ${step === n ? 'bg-black text-white' : step > n ? 'bg-[#C6F25E] text-black' : 'bg-gray-200 text-gray-500'}`}>
                {step > n ? <Check size={13} /> : n}
              </span>
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-400">{step === n ? `Langkah ${n} aktif` : step > n ? 'Selesai' : `Langkah ${n}`}</p>
                <p className="text-sm text-gray-800">{label}</p>
              </div>
            </div>
          ))}
        </div>

        {step === 1 && (
          <div className="grid gap-4 md:grid-cols-12">
            <div className="md:col-span-7">
              {!file ? (
                <div
                  onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(e) => { e.preventDefault(); setDragging(false); chooseFile(e.dataTransfer.files?.[0]); }}
                  className={`flex min-h-[200px] flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed p-6 text-center ${dragging ? 'border-black bg-gray-50' : 'border-gray-200'}`}
                >
                  <UploadCloud className="text-gray-500" />
                  <p className="text-sm font-medium text-gray-800">Tarik &amp; lepas file di sini, atau klik untuk memilih file</p>
                  <p className="text-xs text-gray-400">Mendukung .CSV, .XLSX, .XLS (Maks. {MAX_MB}MB)</p>
                  <button type="button" onClick={() => inputRef.current?.click()} className="mt-2 rounded-full bg-black px-4 py-2 text-xs font-medium text-white">
                    Pilih File dari Komputer
                  </button>
                </div>
              ) : (
                <div className="rounded-2xl border border-gray-200 p-4">
                  <div className="flex items-center gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-green-50"><FileSpreadsheet className="text-green-600" size={16} /></span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-mono text-xs font-bold text-gray-900">{file.name}</p>
                      <p className="text-[11px] text-gray-400">
                        {formatSize(file.size)}{preview ? ` • ${preview.totalRead} baris data teridentifikasi` : ''}
                      </p>
                    </div>
                    <button type="button" onClick={() => inputRef.current?.click()} className="rounded-full border border-gray-200 px-3 py-1 text-xs">Ganti File</button>
                    <button type="button" onClick={reset} aria-label="Hapus file" className="rounded-lg bg-red-50 p-1.5 text-red-500"><Trash2 size={14} /></button>
                  </div>
                  <div className="mt-4 flex items-center justify-between text-[11px] text-gray-500">
                    <span className="flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-[#C6F25E]" /> {parsing ? 'Menganalisis...' : 'Siap dianalisis'}</span>
                    <span className="font-mono font-bold text-gray-800">{parsing ? '...' : '100% Selesai'}</span>
                  </div>
                  <div className="mt-1.5 h-1 rounded-full bg-gray-100">
                    <div className={`h-1 rounded-full bg-black transition-all ${parsing ? 'w-2/3 animate-pulse' : 'w-full'}`} />
                  </div>
                </div>
              )}
              <input ref={inputRef} type="file" accept=".csv,.xlsx,.xls" className="hidden" onChange={(e) => chooseFile(e.target.files?.[0])} />
            </div>

            <div className="rounded-2xl border border-gray-100 p-4 md:col-span-5">
              <p className="mb-3 flex items-center gap-2 text-xs font-bold text-gray-900"><Info size={14} /> Panduan Format Kolom</p>
              <div className="space-y-1.5">
                {COLUMN_GUIDE.map((c) => (
                  <div key={c.col} className="flex items-start justify-between gap-2 rounded-lg bg-[#FAF9F6] px-2.5 py-1.5">
                    <div>
                      <p className="font-mono text-xs font-bold text-gray-900">{c.col}</p>
                      <p className="text-[11px] text-gray-500">{c.desc}</p>
                    </div>
                    <span className={`shrink-0 text-[10px] font-bold ${c.required ? 'text-red-500' : 'text-gray-400'}`}>{c.required ? 'WAJIB' : 'OPSIONAL'}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {step === 2 && preview && (
          <div className="space-y-4">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gray-500">
              <span className="font-mono text-sm font-bold text-gray-900">{file.name}</span>
              <span>{preview.totalRead} baris dibaca. Kolom wajib:</span>
              {['tanggal', 'sku', 'jenis', 'qty'].map((c) => (
                <code key={c} className="rounded bg-gray-100 px-1.5 py-0.5 text-[11px] text-gray-700">{c}</code>
              ))}
            </p>
            <div className="flex flex-wrap gap-2 text-xs font-medium">
              <span className="flex items-center gap-1.5 rounded-full bg-green-50 px-3 py-1 text-green-700"><span className="h-1.5 w-1.5 rounded-full bg-green-500" /> {preview.validCount} baris baru</span>
              <span className="rounded-full bg-gray-100 px-3 py-1 text-gray-600">{preview.duplicateCount} duplikat dilewati</span>
              <span className="flex items-center gap-1.5 rounded-full bg-red-50 px-3 py-1 text-red-600"><span className="h-1.5 w-1.5 rounded-full bg-red-500" /> {preview.errorCount} baris error</span>
            </div>
            <div className="overflow-x-auto rounded-xl border border-gray-100">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="text-[11px] uppercase tracking-wider text-gray-400">
                    <th className="p-3 font-semibold">Tanggal</th>
                    <th className="p-3 font-semibold">Produk</th>
                    <th className="p-3 font-semibold">Jenis</th>
                    <th className="p-3 font-semibold">Qty</th>
                    <th className="p-3 font-semibold">Hasil Cek</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.map((r, i) => {
                    const { cls, Icon } = RESULT_STYLE[r.status];
                    return (
                      <tr key={`${r.sku}-${i}`} className={`border-t border-gray-100 ${r.status === 'duplicate' ? 'opacity-50' : ''}`}>
                        <td className="p-3 text-gray-600">{r.date}</td>
                        <td className="p-3"><p className="font-semibold text-gray-900">{r.name}</p><p className="font-mono text-[11px] text-gray-400">{r.sku}</p></td>
                        <td className="p-3 text-gray-700">{r.type}</td>
                        <td className="p-3 font-semibold text-gray-900">{r.qty}</td>
                        <td className="p-3"><span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold ${cls}`}><Icon size={13} /> {r.message}</span></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {error && (
          <p className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700"><AlertCircle size={14} /> {error}</p>
        )}
      </div>

      <div className="flex items-center justify-between border-t border-gray-100 p-4">
        <button type="button" onClick={step === 2 ? () => setStep(1) : onClose} className="flex items-center gap-2 rounded-full border border-gray-200 px-4 py-2 text-xs">
          <ArrowLeft size={14} /> {step === 2 ? 'Kembali ke Unggah Berkas' : 'Kembali ke Manajemen Stok'}
        </button>
        {step === 1 ? (
          <button type="button" disabled={!preview || parsing} onClick={() => setStep(2)} className="rounded-full bg-black px-5 py-2 text-xs font-medium text-white disabled:bg-gray-300">
            Lanjut ke Cek Hasil Baca
          </button>
        ) : (
          <button type="button" disabled={saving || preview.validCount === 0} onClick={handleSave} className="flex items-center gap-2 rounded-full bg-black px-5 py-2 text-xs font-medium text-white disabled:bg-gray-300">
            {saving ? 'Menyimpan...' : `Simpan ${preview.validCount} Baris Valid`} <Check size={14} className="rounded-full bg-[#C6F25E] p-0.5 text-black" />
          </button>
        )}
      </div>
    </>
  );
}

StockImportTab.propTypes = {
  onClose: PropTypes.func.isRequired,
  onSuccess: PropTypes.func,
};

export default StockImportTab;
