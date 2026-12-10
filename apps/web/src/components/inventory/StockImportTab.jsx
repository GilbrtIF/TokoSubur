
import { useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  FileSpreadsheet,
  Info,
  Trash2,
  UploadCloud,
} from 'lucide-react';

import {
  previewStockFile,
  saveStockImport,
  getErrorMessage,
} from '../../services/stockImportService';

const MAX_MB = 10;
const ALLOWED = ['.csv', '.xlsx', '.xls'];

const COLUMN_GUIDE = [
  {
    col: 'Masuk Keluar',
    desc: 'Tanggal, SKU, Jenis, Qty, Harga Beli Satuan, Supplier, Keterangan. Semua header wajib ada.',
    required: true,
  },
  {
    col: 'Jenis',
    desc: 'RESTOK, RETUR PEMBELI, atau RUSAK/KADALUARSA.',
    required: true,
  },
  {
    col: 'RESTOK',
    desc: 'Harga Beli Satuan dan Supplier wajib diisi. Qty induk boleh ditulis, misalnya 1 karung.',
    required: true,
  },
  {
    col: 'Pemecahan / Rakit Paket',
    desc: 'Biarkan kosong pada impor ini; gunakan fitur mutasi stok untuk operasi tersebut.',
    required: false,
  },
];

const RESULT_STYLE = {
  valid: {
    cls: 'bg-green-50 text-green-700',
    Icon: CheckCircle2,
  },
  duplicate: {
    cls: 'bg-gray-100 text-gray-600',
    Icon: Info,
  },
  error: {
    cls: 'bg-red-100 text-red-700',
    Icon: AlertCircle,
  },
};

const formatSize = (bytes) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/**
 * Format waktu kedaluwarsa menggunakan zona waktu WIB.
 */
const formatExpiryDate = (value) => {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return 'Waktu tidak tersedia';
  }

  return new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: 'Asia/Jakarta',
  }).format(date);
};

function StockImportTab({ onClose, onSuccess }) {
  const inputRef = useRef(null);

  // ============================================================
  // 1. COMPONENT STATE
  // ============================================================

  const [step, setStep] = useState(1);
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [typeFilter, setTypeFilter] = useState('all');

  const [error, setError] = useState('');

  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dragging, setDragging] = useState(false);

  // Digunakan untuk memperbarui countdown.
  const [now, setNow] = useState(() => Date.now());

  // Menyimpan status preview yang sudah ditolak oleh server.
  // Nilai: null, 'expired', atau 'used'.
  const [previewUnavailableReason, setPreviewUnavailableReason] =
    useState(null);

  // ============================================================
  // 2. PREVIEW EXPIRY CALCULATION
  // ============================================================

  const previewExpiresAt = preview?.raw?.expiresAt;

  const expiresAtTimestamp = previewExpiresAt
    ? Date.parse(previewExpiresAt)
    : Number.NaN;

  const hasValidExpiry = Number.isFinite(expiresAtTimestamp);

  const previewExpiredByTime =
    hasValidExpiry && now >= expiresAtTimestamp;

  const previewExpired =
    previewExpiredByTime ||
    previewUnavailableReason === 'expired';

  const previewAlreadyUsed =
    previewUnavailableReason === 'used';

  const previewUnavailable =
    !hasValidExpiry ||
    previewExpired ||
    previewAlreadyUsed;

  const remainingSeconds = hasValidExpiry
    ? Math.max(0, Math.ceil((expiresAtTimestamp - now) / 1000))
    : 0;

  const remainingMinutes = Math.floor(remainingSeconds / 60);

  const remainingSecondsPart = remainingSeconds % 60;

  // ============================================================
  // 3. UPDATE COUNTDOWN EVERY SECOND
  // ============================================================

  useEffect(() => {
    if (
      !previewExpiresAt ||
      !Number.isFinite(Date.parse(previewExpiresAt))
    ) {
      return undefined;
    }

    const intervalId = window.setInterval(() => {
      setNow(Date.now());
    }, 1000);

    return () => window.clearInterval(intervalId);
  }, [previewExpiresAt]);

  // ============================================================
  // 4. RESET FILE AND PREVIEW
  // ============================================================

  const reset = () => {
    setFile(null);
    setPreview(null);
    setTypeFilter('all');
    setError('');

    setPreviewUnavailableReason(null);

    setParsing(false);
    setSaving(false);

    setStep(1);
    setNow(Date.now());

    if (inputRef.current) {
      inputRef.current.value = '';
    }
  };

  // ============================================================
  // 5. SELECT AND UPLOAD FILE
  // ============================================================

  const chooseFile = async (selected) => {
    if (!selected) return;

    const ext = selected.name
      .slice(selected.name.lastIndexOf('.'))
      .toLowerCase();

    if (!ALLOWED.includes(ext)) {
      setError(
        'Format file harus CSV atau Excel (.csv, .xlsx, .xls).',
      );

      setFile(null);
      setPreview(null);

      if (inputRef.current) {
        inputRef.current.value = '';
      }

      return;
    }

    if (selected.size > MAX_MB * 1024 * 1024) {
      setError(`Ukuran file maksimal ${MAX_MB} MB.`);

      setFile(null);
      setPreview(null);

      if (inputRef.current) {
        inputRef.current.value = '';
      }

      return;
    }

    setError('');
    setFile(selected);
    setPreview(null);
    setTypeFilter('all');

    setPreviewUnavailableReason(null);

    setParsing(true);

    try {
      const result = await previewStockFile(selected);

      setPreview(result);
      setNow(Date.now());
    } catch (err) {
      setError(getErrorMessage(err));

      setFile(null);
      setPreview(null);

      if (inputRef.current) {
        inputRef.current.value = '';
      }
    } finally {
      setParsing(false);
    }
  };

  // ============================================================
  // 6. COMMIT STOCK IMPORT
  // ============================================================

  const handleSave = async () => {
    if (!preview) {
      setError('Preview tidak tersedia. Silakan unggah ulang berkas.');
      return;
    }

    if (!hasValidExpiry) {
      setError(
        'Informasi masa berlaku preview tidak tersedia. Silakan unggah ulang berkas.',
      );
      return;
    }

    if (previewExpired) {
      setError(
        'Preview sudah kedaluwarsa. Silakan unggah ulang berkas.',
      );
      return;
    }

    if (previewAlreadyUsed) {
      setError(
        'Preview sudah pernah digunakan. Silakan unggah ulang berkas.',
      );
      return;
    }

    setSaving(true);
    setError('');

    try {
      // Backend hanya menerima previewId.
      // Detail baris diambil kembali dari PostgreSQL.
      const result = await saveStockImport({ preview });

      // Refresh data Inventory melalui parent component.
      onSuccess?.(result);

      onClose();
    } catch (err) {
      const statusCode = err?.response?.status;

      if (statusCode === 410) {
        setPreviewUnavailableReason('expired');

        setError(
          'Preview sudah kedaluwarsa. Silakan unggah ulang berkas.',
        );
      } else if (statusCode === 409) {
        setPreviewUnavailableReason('used');

        setError(
          'Preview sudah pernah digunakan. Silakan unggah ulang berkas.',
        );
      } else {
        setError(getErrorMessage(err));
      }
    } finally {
      setSaving(false);
    }
  };

  // ============================================================
  // 7. DERIVED BUTTON STATE
  // ============================================================

  const allRowsAreDuplicates =
    preview?.validCount === 0 &&
    preview?.errorCount === 0 &&
    preview?.duplicateCount > 0;

  const previewTypes = [...new Set((preview?.rows || []).map((row) => row.type).filter((type) => type && type !== '-'))];
  const visibleRows = preview?.rows.filter((row) => typeFilter === 'all' || row.type === typeFilter) || [];

  const canSave =
    Boolean(preview) &&
    hasValidExpiry &&
    !previewUnavailable &&
    !saving &&
    (preview.validCount > 0 || preview.errorCount > 0);

  const saveButtonLabel = saving
    ? 'Menyimpan...'
    : !hasValidExpiry
      ? 'Preview Tidak Valid'
      : previewAlreadyUsed
        ? 'Preview Sudah Digunakan'
        : previewExpired
          ? 'Preview Kedaluwarsa'
          : preview.validCount > 0
            ? `Simpan ${preview.validCount} Baris Valid`
            : preview.errorCount > 0
              ? `Catat ${preview.errorCount} Baris Ditolak`
              : 'Semua Baris Duplikat';

  // ============================================================
  // 8. RENDER
  // ============================================================

  return (
    <div className="flex h-full min-h-0 flex-col">

      {/* ======================================================
          CONTENT AREA
      ====================================================== */}

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain touch-pan-y p-4 sm:space-y-5 sm:p-5">

        {/* STEP INDICATOR */}

        <div className="grid grid-cols-2 gap-2 rounded-xl border border-gray-100 bg-[#FAF9F6] p-2">
          {[
            { n: 1, label: 'Unggah berkas' },
            { n: 2, label: 'Cek hasil baca dan simpan' },
          ].map(({ n, label }) => (
            <div
              key={n}
              className={`flex min-w-0 items-center gap-2 rounded-lg border px-2 py-2.5 sm:gap-3 sm:px-3 ${
                step === n
                  ? 'border-gray-200 bg-white'
                  : 'border-transparent bg-transparent'
              }`}
            >
              <span
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                  step === n
                    ? 'bg-black text-white'
                    : step > n
                      ? 'bg-[#C6F25E] text-black'
                      : 'bg-gray-200 text-gray-500'
                }`}
              >
                {step > n ? <Check size={13} /> : n}
              </span>

              <div className="min-w-0">
                <p className={`text-[10px] font-semibold uppercase tracking-wider ${step === n ? 'text-[#6B8E23]' : 'text-gray-400'}`}>
                  {step === n
                    ? `Langkah ${n} aktif`
                    : step > n
                      ? 'Selesai'
                      : `Langkah ${n}`}
                </p>

                <p className="text-[11px] leading-tight text-gray-800 sm:text-xs">
                  {label}
                </p>
              </div>
            </div>
          ))}
        </div>

        {/* ====================================================
            STEP 1: UPLOAD FILE
        ==================================================== */}

        {step === 1 && (
          <div className="grid gap-4 md:grid-cols-12">

            {/* UPLOAD AREA */}

            <div className="md:col-span-7">
              {!file ? (
                <div
                  onDragOver={(event) => {
                    event.preventDefault();
                    setDragging(true);
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(event) => {
                    event.preventDefault();
                    setDragging(false);
                    chooseFile(event.dataTransfer.files?.[0]);
                  }}
                  className={`flex min-h-[220px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed bg-[#FAF9F6] p-5 text-center transition-colors ${
                    dragging
                      ? 'border-black bg-gray-50'
                      : 'border-gray-300'
                  }`}
                >
                  <span className="mb-1 grid h-10 w-10 place-items-center rounded-xl bg-white text-black shadow-sm"><UploadCloud size={20} /></span>

                  <p className="text-sm font-medium text-gray-800">
                    Tarik & lepas file di sini, atau klik untuk memilih file
                  </p>

                  <p className="text-xs text-gray-400">
                    Mendukung .CSV, .XLSX, .XLS (Maks. {MAX_MB}MB)
                  </p>

                  <button
                    type="button"
                    onClick={() => inputRef.current?.click()}
                    className="mt-2 inline-flex min-h-9 items-center gap-2 rounded-full bg-black px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-gray-800"
                  >
                    <UploadCloud size={14} className="text-[#C6F25E]" /> Pilih File dari Komputer
                  </button>
                </div>
              ) : (
                <div className="rounded-xl border border-gray-200 bg-[#FAF9F6] p-4">
                  <div className="flex items-center gap-3">

                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-green-50">
                      <FileSpreadsheet className="text-green-600" size={16} />
                    </span>

                    <div className="min-w-0 flex-1">
                      <p className="truncate font-mono text-xs font-bold text-gray-900">
                        {file.name}
                      </p>

                      <p className="text-[11px] text-gray-400">
                        {formatSize(file.size)}
                        {preview
                          ? ` • ${preview.totalRead} baris data teridentifikasi`
                          : ''}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        if (inputRef.current) {
                          inputRef.current.value = '';
                          inputRef.current.click();
                        }
                      }}
                      disabled={parsing}
                      className="rounded-full border border-gray-200 px-3 py-1 text-xs transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Ganti File
                    </button>

                    <button
                      type="button"
                      onClick={reset}
                      disabled={parsing}
                      aria-label="Hapus file"
                      className="rounded-lg bg-red-50 p-1.5 text-red-500 transition-colors hover:bg-red-100 disabled:opacity-50"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>

                  <div className="mt-4 flex items-center justify-between text-[11px] text-gray-500">
                    <span className="flex items-center gap-1.5">
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          parsing
                            ? 'animate-pulse bg-yellow-400'
                            : 'bg-[#C6F25E]'
                        }`}
                      />

                      {parsing ? 'Menganalisis...' : 'Siap dianalisis'}
                    </span>

                    <span className="font-mono font-bold text-gray-800">
                      {parsing ? '...' : '100% Selesai'}
                    </span>
                  </div>

                  <div className="mt-1.5 h-1 rounded-full bg-gray-100">
                    <div
                      className={`h-1 rounded-full transition-all duration-300 ${
                        parsing
                          ? 'w-2/3 animate-pulse bg-yellow-400'
                          : 'w-full bg-black'
                      }`}
                    />
                  </div>
                </div>
              )}

              <input
                ref={inputRef}
                type="file"
                accept=".csv,.xlsx,.xls"
                className="hidden"
                onChange={(event) =>
                  chooseFile(event.target.files?.[0])
                }
              />
            </div>

            {/* COLUMN GUIDE */}

            <div className="rounded-2xl border border-gray-100 p-4 md:col-span-5">
              <p className="mb-3 flex items-center gap-2 text-xs font-bold text-gray-900">
                <Info size={14} />
                Panduan Format Kolom
              </p>

              <div className="space-y-1.5">
                {COLUMN_GUIDE.map((column) => (
                  <div
                    key={column.col}
                    className="flex items-start justify-between gap-2 rounded-lg bg-[#FAF9F6] px-2.5 py-1.5"
                  >
                    <div>
                      <p className="font-mono text-xs font-bold text-gray-900">
                        {column.col}
                      </p>

                      <p className="text-[11px] text-gray-500">
                        {column.desc}
                      </p>
                    </div>

                    <span
                      className={`shrink-0 text-[10px] font-bold ${
                        column.required
                          ? 'text-red-500'
                          : 'text-gray-400'
                      }`}
                    >
                      {column.required ? 'WAJIB' : 'OPSIONAL'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ====================================================
            STEP 2: PREVIEW
        ==================================================== */}

        {step === 2 && preview && (
          <div className="space-y-4">

            {/* FILE INFORMATION */}

            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gray-500">
              <span className="font-mono text-sm font-bold text-gray-900">
                {file?.name}
              </span>

              <span>
                {preview.totalRead} baris dibaca. Kolom wajib:
              </span>

              {['Tanggal', 'SKU', 'Jenis', 'Qty'].map((column) => (
                <code
                  key={column}
                  className="rounded bg-gray-100 px-1.5 py-0.5 text-[11px] text-gray-700"
                >
                  {column}
                </code>
              ))}
            </p>

            {previewTypes.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="mr-1 font-medium text-gray-500">Jenis</span>
                {['all', ...previewTypes].map((type) => (
                  <button
                    key={type}
                    type="button"
                    onClick={() => setTypeFilter(type)}
                    aria-pressed={typeFilter === type}
                    className={`min-h-8 rounded-full border px-3 font-medium transition-colors ${typeFilter === type ? 'border-black bg-black text-white' : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50'}`}
                  >
                    {type === 'all' ? 'Semua' : type}
                  </button>
                ))}
              </div>
            )}

            {/* PREVIEW SUMMARY */}

            <div className="flex flex-wrap gap-2 text-xs font-medium">
              <span className="flex items-center gap-1.5 rounded-full bg-green-50 px-3 py-1 text-green-700">
                <span className="h-1.5 w-1.5 rounded-full bg-green-500" />
                {preview.validCount} baris baru
              </span>

              <span className="rounded-full bg-gray-100 px-3 py-1 text-gray-600">
                {preview.duplicateCount} duplikat dilewati
              </span>

              <span className="flex items-center gap-1.5 rounded-full bg-red-50 px-3 py-1 text-red-600">
                <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
                {preview.errorCount} baris error
              </span>
            </div>

            {/* EXPIRED / UNAVAILABLE PREVIEW INFORMATION */}

            {!hasValidExpiry ? (
              <div className="flex flex-col gap-3 rounded-xl border border-red-200 bg-red-50 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-2">
                  <AlertCircle
                    size={18}
                    className="mt-0.5 shrink-0 text-red-600"
                  />

                  <div>
                    <p className="text-xs font-bold text-red-800">
                      Informasi masa berlaku preview tidak tersedia.
                    </p>

                    <p className="mt-1 text-xs text-red-700">
                      Unggah ulang berkas untuk mendapatkan preview baru.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={reset}
                  className="shrink-0 rounded-full bg-black px-4 py-2 text-xs font-semibold text-white hover:bg-gray-800"
                >
                  Unggah Ulang
                </button>
              </div>
            ) : previewAlreadyUsed ? (
              <div className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-2">
                  <AlertCircle
                    size={18}
                    className="mt-0.5 shrink-0 text-amber-600"
                  />

                  <div>
                    <p className="text-xs font-bold text-amber-800">
                      Preview sudah pernah digunakan.
                    </p>

                    <p className="mt-1 text-xs text-amber-700">
                      Preview ini tidak dapat digunakan kembali.
                      Silakan unggah ulang berkas.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={reset}
                  className="shrink-0 rounded-full bg-black px-4 py-2 text-xs font-semibold text-white hover:bg-gray-800"
                >
                  Unggah Ulang
                </button>
              </div>
            ) : previewExpired ? (
              <div className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-2">
                  <AlertCircle
                    size={18}
                    className="mt-0.5 shrink-0 text-amber-600"
                  />

                  <div>
                    <p className="text-xs font-bold text-amber-800">
                      Preview sudah kedaluwarsa.
                    </p>

                    <p className="mt-1 text-xs text-amber-700">
                      Silakan unggah ulang berkas untuk membuat preview baru.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={reset}
                  className="shrink-0 rounded-full bg-black px-4 py-2 text-xs font-semibold text-white hover:bg-gray-800"
                >
                  Unggah Ulang
                </button>
              </div>
            ) : (
              <div
                className="rounded-xl border border-blue-100 bg-blue-50 p-3"
                aria-live="polite"
              >
                <p className="text-xs font-semibold text-blue-800">
                  Preview berlaku sampai{' '}
                  {formatExpiryDate(previewExpiresAt)} WIB
                </p>

                <p className="mt-1 text-xs text-blue-700">
                  Waktu tersisa: {remainingMinutes} menit{' '}
                  {remainingSecondsPart} detik.
                  {' '}Preview hanya dapat digunakan satu kali.
                </p>
              </div>
            )}

            {/* ALL REJECTED ROWS INFORMATION */}

            {preview.validCount === 0 && preview.errorCount > 0 && (
              <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
                <AlertCircle
                  size={18}
                  className="mt-0.5 shrink-0 text-amber-600"
                />

                <div>
                  <p className="text-xs font-bold text-amber-800">
                    Tidak ada mutasi stok yang dapat disimpan.
                  </p>

                  <p className="mt-1 text-xs leading-relaxed text-amber-700">
                    Jika dilanjutkan, sistem hanya akan mencatat{' '}
                    {preview.errorCount} baris yang ditolak ke laporan
                    import. Tidak ada perubahan jumlah stok produk.
                  </p>
                </div>
              </div>
            )}

            {/* ALL DUPLICATE ROWS INFORMATION */}

            {allRowsAreDuplicates && (
              <div className="rounded-xl border border-gray-200 bg-gray-50 p-4">
                <p className="text-xs font-semibold text-gray-700">
                  Semua baris merupakan duplikat.
                </p>

                <p className="mt-1 text-xs text-gray-500">
                  Tidak ada mutasi baru atau laporan penolakan yang perlu
                  disimpan.
                </p>
              </div>
            )}

            {/* PREVIEW TABLE */}

            <div className="max-h-72 space-y-2 overflow-y-auto sm:hidden">
              {visibleRows.map((row, index) => {
                const { cls, Icon } = RESULT_STYLE[row.status];
                return <article key={`${row.sku}-${index}`} className={`min-w-0 rounded-xl border border-gray-100 p-3 text-xs ${row.status === 'duplicate' ? 'bg-gray-50 opacity-60' : 'bg-white'}`}>
                  <div className="flex min-w-0 items-start justify-between gap-2"><div className="min-w-0"><p className="break-words font-semibold text-gray-900">{row.name}</p><p className="mt-0.5 break-all font-mono text-[10px] text-gray-500">{row.sku}</p></div><span className="shrink-0 text-gray-500">{row.date}</span></div>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-3"><span className="font-medium text-gray-700">{row.type} · {row.qty}</span><span className={`inline-flex items-center gap-1 rounded-full px-2 py-1 font-semibold ${cls}`}><Icon size={13} />{row.message}</span></div>
                </article>;
              })}
            </div>
            <div className="hidden max-h-72 overflow-auto rounded-xl border border-gray-100 sm:block">
              <table className="w-full min-w-[600px] text-left text-xs">
                <thead>
                  <tr className="bg-[#FAF9F6] text-[11px] uppercase tracking-wider text-gray-400">
                    <th className="p-3 font-semibold">Tanggal</th>
                    <th className="p-3 font-semibold">Produk</th>
                    <th className="p-3 font-semibold">Jenis</th>
                    <th className="p-3 font-semibold">Qty</th>
                    <th className="p-3 font-semibold">Hasil Cek</th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-gray-100">
                  {visibleRows.map((row, index) => {
                    const { cls, Icon } = RESULT_STYLE[row.status];

                    return (
                      <tr
                        key={`${row.sku}-${index}`}
                        className={
                          row.status === 'duplicate'
                            ? 'bg-gray-50/50 opacity-50'
                            : 'hover:bg-gray-50/50'
                        }
                      >
                        <td className="p-3 text-gray-600">
                          {row.date}
                        </td>

                        <td className="p-3">
                          <p className="font-semibold text-gray-900">
                            {row.name}
                          </p>

                          <p className="font-mono text-[10px] uppercase text-gray-400">
                            {row.sku}
                          </p>
                        </td>

                        <td className="p-3 text-gray-700">
                          {row.type}
                        </td>

                        <td className="p-3 font-semibold text-gray-900">
                          {row.qty}
                        </td>

                        <td className="p-3">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-semibold ${cls}`}
                          >
                            <Icon size={13} />
                            {row.message}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ERROR MESSAGE */}

        {error && (
          <div
            className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700"
            role="alert"
          >
            <AlertCircle size={16} className="shrink-0" />
            {error}
          </div>
        )}
      </div>

      {/* ======================================================
          FOOTER ACTIONS
      ====================================================== */}

      <div className="flex shrink-0 flex-col-reverse items-center justify-between gap-3 border-t border-gray-100 bg-[#FAF9F6] p-4 sm:flex-row sm:px-5">

        {/* BACK BUTTON */}

        <button
          type="button"
          disabled={parsing || saving}
          onClick={
            step === 2
              ? () => setStep(1)
              : onClose
          }
          className="flex w-full items-center justify-center gap-2 rounded-full border border-gray-200 px-5 py-2.5 text-xs font-medium text-gray-700 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
        >
          <ArrowLeft size={14} />

          {step === 2
            ? 'Kembali ke Unggah Berkas'
            : 'Kembali ke Manajemen Stok'}
        </button>

        {/* STEP 1 ACTION */}

        {step === 1 ? (
          <button
            type="button"
            disabled={!preview || parsing || saving}
            onClick={() => setStep(2)}
            className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-full bg-black px-5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-gray-800 disabled:cursor-not-allowed disabled:bg-gray-200 disabled:text-gray-400 sm:w-auto"
          >
            Lanjut ke Cek Hasil Baca
            <ArrowRight size={15} className="rounded-full bg-[#C6F25E] p-0.5 text-black" />
          </button>
        ) : (

          /* STEP 2 ACTION */

          <button
            type="button"
            disabled={!canSave}
            onClick={handleSave}
            className="flex w-full items-center justify-center gap-2 rounded-full bg-black px-6 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-gray-800 disabled:cursor-not-allowed disabled:bg-gray-300 sm:w-auto"
          >
            {saveButtonLabel}

            <Check
              size={16}
              className="rounded-full bg-[#C6F25E] p-0.5 text-black"
            />
          </button>
        )}
      </div>
    </div>
  );
}

StockImportTab.propTypes = {
  onClose: PropTypes.func.isRequired,
  onSuccess: PropTypes.func,
};

export default StockImportTab;
