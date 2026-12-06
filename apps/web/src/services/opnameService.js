import api from './api';
import { extractError } from '../utils/apiError';

const ALLOWED_REASONS = new Set([
  'Lengkap',
  'Rusak',
  'Belum dicatat',
  'Pecah/susut',
  'Lainnya',
]);

const normalizeReason = (rawReason, diff) => {
  if (diff === 0) return null;
  const trimmed = String(rawReason || '').trim();
  if (!trimmed) return 'Lainnya';
  return ALLOWED_REASONS.has(trimmed) ? trimmed : 'Lainnya';
};

const buildNote = (rawReason, rawNote, diff) => {
  const noteText = String(rawNote || '').trim();
  const reasonText = String(rawReason || '').trim();
  if (diff !== 0 && reasonText && !ALLOWED_REASONS.has(reasonText)) {
    return noteText ? `${reasonText} - ${noteText}` : reasonText;
  }
  return noteText || null;
};

export async function fetchOpnameSheet(level = 'sku', search = '') {
  const params = { level };
  if (search.trim()) params.search = search.trim();

  try {
    const response = await api.get('/stocks/opname/sheet', { params });
    return response.data.data;
  } catch (error) {
    throw new Error(extractError(error, 'Gagal memuat lembar kerja opname.'), { cause: error });
  }
}

const toPayload = (date, level, rows) => ({
  tanggal: date,
  level,
  items: rows.map((row) => ({
    sku: row.sku,
    stokFisik: Number(row.physical),
    alasanSelisih: normalizeReason(row.reason, row.diff),
    catatan: buildNote(row.reason, row.note, row.diff),
  })),
});

/**
 * Menyimpan opname per SKU lalu bahan induk, BERURUTAN (bukan paralel) supaya
 * kegagalan di langkah kedua tidak membuat langkah pertama ikut diulang.
 * Bila langkah pertama sudah tersimpan tetapi langkah kedua gagal, error yang
 * dilempar memiliki `savedSku = true` agar UI tidak menyimpan ulang baris SKU.
 */
export async function saveOpname({ date, sku = [], bulk = [] }) {
  const results = [];
  let savedSku = false;

  try {
    if (sku.length > 0) {
      const res = await api.post('/stocks/opname', toPayload(date, 'sku', sku));
      results.push(res.data.data);
      savedSku = true;
    }

    if (bulk.length > 0) {
      const res = await api.post('/stocks/opname', toPayload(date, 'induk', bulk));
      results.push(res.data.data);
    }
  } catch (error) {
    const message = extractError(error, 'Gagal menyimpan hasil stok opname.');
    const wrapped = new Error(
      savedSku
        ? `Opname per SKU sudah tersimpan, tetapi bahan induk gagal: ${message}`
        : message,
      { cause: error },
    );
    wrapped.savedSku = savedSku;
    throw wrapped;
  }

  const totalChecked = results.reduce(
    (sum, data) => sum + (data?.summary?.totalChecked || 0),
    0,
  );

  return {
    status: 'success',
    message: `Stok opname tanggal ${date} berhasil disimpan (${totalChecked} item diperiksa).`,
    results,
  };
}