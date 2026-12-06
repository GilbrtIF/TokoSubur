// Label jenis aktivitas di UI -> nilai query `type` pada GET /api/stocks/history.
export const ACTIVITY_TYPE_PARAM = {
  'Stok Opname': 'opname',
  'Import File Stok': 'import',
  'Catat Stok Manual': 'manual',
};

export const ACTIVITY_TYPES = Object.keys(ACTIVITY_TYPE_PARAM);

// Label jenis mutasi stok dari Back-End.
export const MOVEMENT_LABELS = {
  RESTOCK_IN: 'Restok',
  RETURN_IN: 'Retur',
  DAMAGED_OUT: 'Rusak',
  ADJUSTMENT: 'Penyesuaian',
  REPACK_OUT: 'Repack (keluar)',
  REPACK_IN: 'Repack (masuk)',
  ASSEMBLE_OUT: 'Rakit (komponen keluar)',
  ASSEMBLE_IN: 'Rakit (paket masuk)',
  SALE_OFFLINE: 'Penjualan offline',
  SALE_ONLINE: 'Penjualan online',
};
