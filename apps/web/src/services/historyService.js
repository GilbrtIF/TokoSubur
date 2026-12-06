import api from './api';
import { extractError } from '../utils/apiError';
import { ACTIVITY_TYPE_PARAM, MOVEMENT_LABELS } from '../utils/historyUtils';

// 'YYYY-MM-DD' -> 'DD / MM / YYYY'
const formatDate = (iso) => (iso ? String(iso).slice(0, 10).split('-').reverse().join(' / ') : '-');

// Waktu dari Back-End berupa timestamp ISO; tampilkan dalam WIB. Opname tidak punya jam.
const formatTime = (value) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const time = new Intl.DateTimeFormat('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Jakarta',
  }).format(date);
  return `${time.replace(':', '.')} WIB`;
};

const orDash = (value) => (value === null || value === undefined || value === '' ? '-' : value);

const mapItem = (event, item, index) => {
  const isOpname = event.tipe === 'opname';

  return {
    id: `${event.id}-${item.sku}-${index}`,
    name: item.nama || item.sku,
    sku: item.sku,
    systemStock: orDash(item.stokSistem),
    physicalStock: orDash(item.stokFisik),
    // Opname: selisih fisik-sistem. Import/manual: qty mutasi bertanda.
    diff: isOpname ? (item.selisih ?? 0) : (item.qty ?? 0),
    reason: isOpname
      ? orDash(item.alasan)
      : MOVEMENT_LABELS[item.jenis] || item.jenis || '-',
    notes: orDash(item.catatan),
  };
};

const mapGroup = (event) => ({
  id: event.id,
  isoDate: String(event.tanggal).slice(0, 10),
  date: formatDate(event.tanggal),
  time: formatTime(event.waktu),
  type: event.label,
  items: (event.items || []).map((item, index) => mapItem(event, item, index)),
});

/**
 * Riwayat aktivitas stok. Kontrak: GET /api/stocks/history
 * Query: type (opname|import|manual), from, to, includeItems, limit, offset.
 */
export const fetchStockHistory = async ({
  from,
  to,
  type,
  limit = 20,
  offset = 0,
} = {}) => {
  const params = { limit, offset, includeItems: true };
  if (from) params.from = from;
  if (to) params.to = to;
  if (type && ACTIVITY_TYPE_PARAM[type]) params.type = ACTIVITY_TYPE_PARAM[type];

  let payload;
  try {
    const response = await api.get('/stocks/history', { params });
    payload = response.data;
  } catch (error) {
    throw new Error(extractError(error, 'Gagal memuat riwayat stok.'), { cause: error });
  }

  if (payload?.status !== 'success' || !Array.isArray(payload.data)) {
    throw new Error(payload?.message || 'Format response riwayat stok tidak sesuai.');
  }

  return {
    groups: payload.data.map(mapGroup),
    meta: {
      limit: Number(payload.meta?.limit ?? limit),
      offset: Number(payload.meta?.offset ?? offset),
      total: Number(payload.meta?.total ?? payload.data.length),
    },
  };
};
