const crypto = require('crypto');
const stockRepository = require('../repositories/stockRepository');
const productRepository = require('../repositories/productRepository');
const dataProcessingClient = require('../integrations/dataProcessingClient');
const InvariantError = require('../exceptions/invariantError');
const NotFoundError = require('../exceptions/notFoundError');
const AuthenticationError = require('../exceptions/authenticationError');
const { ServiceUnavailableError } = require('../exceptions');
const {
  parseStockTemplate,
  parsePurchasePrice,
} = require('../utils/importTemplateParser');

const {
  validateStockImportPreviewData,
} = require('../validators/stockValidator');

const IMPORT_MOVEMENT_ALIASES = {
  restok: 'RESTOCK_IN',
  'retur pembeli': 'RETURN_IN',
  'rusak/kadaluarsa': 'DAMAGED_OUT',
  restock_in: 'RESTOCK_IN',
  retur: 'RETURN_IN',
  return_in: 'RETURN_IN',
  rusak: 'DAMAGED_OUT',
  damaged_out: 'DAMAGED_OUT',
  penyesuaian: 'ADJUSTMENT',
  adjustment: 'ADJUSTMENT',
};

// SKU induk 50 kg mengikuti aturan normalisasi harga pada pipeline.
const PURCHASE_PRICE_PARENT_SKUS = new Set([
  'UREA50KG',
  'KCL50KG',
  'DLMT50KG',
  'FRTPHS50KG',
]);

const normalizePurchasePrice = (price, sku) => {
  const normalized = PURCHASE_PRICE_PARENT_SKUS.has(sku)
    ? price / 50
    : price;

  return Number(normalized.toFixed(2));
};

const toNullableNumber = (value) => {
  if (value === null || value === undefined) {
    return null;
  }
  return Number(value);
};

const isValidIsoDate = (dateStr) => {
  if (typeof dateStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return false;
  }
  const [year, month, day] = dateStr.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
};

const getStocks = async (query) => {
  const [rows, total] = await Promise.all([
    stockRepository.findStocks(query),
    stockRepository.countStocks(query),
  ]);

  const data = rows.map((row) => ({
    sku: row.sku,
    productId: Number(row.product_id),
    nama: row.nama,
    kategori: row.kategori,
    isSellable: Boolean(row.is_sellable),
    isBundle: Boolean(row.is_bundle),
    isIndukPemecahan: Boolean(row.is_induk_pemecahan),
    satuanStok: row.satuan_stok,
    skuInduk: row.sku_induk || null,
    namaInduk: row.nama_induk || null,
    faktorKeInduk: toNullableNumber(row.faktor_ke_induk),
    currentStock: Number(row.stok_sistem),
    stokSistem: Number(row.stok_sistem),
    safetyStock: Number(row.safety_stock),
    reorderPoint: Number(row.reorder_point),
    ambangBatas: Number(row.ambang_batas),
    tanggalOpname: row.tanggal_opname || null,
    stokFisik: toNullableNumber(row.stok_fisik),
    selisih: toNullableNumber(row.selisih),
    stokCukupHari: toNullableNumber(row.estimasi_hari_habis),
    status: row.status,
  }));

  return {
    data,
    meta: {
      limit: query.limit,
      offset: query.offset,
      total,
    },
  };
};

const getStockSummary = async () => {
  const row = await stockRepository.getStockSummary();

  return {
    totalSkuAktif: Number(row.total_sku_aktif),
    totalSkuKritis: Number(row.total_sku_kritis),
    prediksiRestock: Number(row.prediksi_restock),
    totalSelisihOpname: Number(row.total_selisih_opname),
    lastUpdatedDate: row.last_updated_date || null,
  };
};

const getStockAlerts = async () => {
  const [repackRows, bundleRows, restockRows] = await Promise.all([
    stockRepository.findRepackAlerts(),
    stockRepository.findBundleAlerts(),
    stockRepository.findRestockAlerts(),
  ]);

  const repack = repackRows.map((row) => ({
    sku: row.sku,
    namaProduk: row.nama_produk,
    satuanStok: row.satuan_stok,
    stokKemasanSaatIni: Number(row.stok_kemasan_saat_ini),
    ambangPemecahan: Number(row.ambang_pemecahan),
    skuInduk: row.sku_induk,
    namaInduk: row.nama_induk,
    satuanStokInduk: row.satuan_stok_induk,
    stokIndukSaatIni: Number(row.stok_induk_saat_ini),
    faktorKeInduk: Number(row.faktor_ke_induk),
    saranQtyKemasan: Number(row.saran_qty_kemasan),
    saranQtyInduk: Number(row.saran_qty_induk),
    statusInduk: row.status_induk,
  }));

  const assemble = bundleRows.map((row) => ({
    skuPaket: row.sku_paket,
    namaPaket: row.nama_paket,
    satuanStok: row.satuan_stok,
    stokPaketJadi: Number(row.stok_paket_jadi),
    maksPaketBisaDirakit: Number(row.maks_paket_bisa_dirakit),
    perluDirakit: Boolean(row.perlu_dirakit),
  }));

  const restock = restockRows.map((row) => ({
    sku: row.sku,
    nama: row.nama,
    kategori: row.kategori,
    satuanStok: row.satuan_stok,
    satuanBeli: row.satuan_beli,
    isiPerPembelian: Number(row.isi_per_pembelian),
    supplierUtama: row.supplier_utama,
    namaSupplier: row.nama_supplier,
    leadTimeHari: Number(row.lead_time_hari),
    stokSaatIni: Number(row.stok_saat_ini),
    stokPengaman: Number(row.stok_pengaman),
    titikPesanUlang: Number(row.titik_pesan_ulang),
    prediksiKebutuhan30Hari: Number(row.prediksi_kebutuhan_30_hari),
    selisihKebutuhanStok: Number(row.selisih_kebutuhan_stok),
    saranJumlahBeli: Number(row.saran_jumlah_beli),
  }));

  return {
    summary: {
      repackCount: repack.length,
      assembleCount: assemble.length,
      restockCount: restock.length,
    },
    repack,
    assemble,
    restock,
  };
};

const getStockMovements = async ({ sku, limit, offset }) => {
  const productHeader = await stockRepository.findProductStockHeader(sku);
  if (!productHeader) {
    throw new NotFoundError(`Produk dengan SKU ${sku} tidak ditemukan`);
  }

  const [rows, total] = await Promise.all([
    stockRepository.findStockMovements({ sku, limit, offset }),
    stockRepository.countStockMovements(sku),
  ]);

  const movements = rows.map((row) => ({
    movementId: Number(row.movement_id),
    tanggal: row.tanggal,
    orderDate: row.order_date || null,
    sku: row.sku,
    namaProduk: row.nama_produk,
    satuanStok: row.satuan_stok,
    jenis: row.jenis,
    arah: row.arah,
    keteranganJenis: row.keterangan_jenis,
    qty: Number(row.qty),
    saldoBerjalan: Number(row.saldo_berjalan),
    ref: row.ref || null,
    sumber: row.sumber || null,
    batchId: toNullableNumber(row.batch_id),
  }));

  return {
    product: {
      sku: productHeader.sku,
      productId: Number(productHeader.product_id),
      nama: productHeader.nama,
      kategori: productHeader.kategori,
      satuanStok: productHeader.satuan_stok,
      isActive: Boolean(productHeader.is_active),
      isSellable: Boolean(productHeader.is_sellable),
      isBundle: Boolean(productHeader.is_bundle),
      isIndukPemecahan: Boolean(productHeader.is_induk_pemecahan),
      stokSaatIni: Number(productHeader.stok_saat_ini),
    },
    movements,
    meta: {
      limit,
      offset,
      total,
    },
  };
};

const round2 = (value) => Math.round(Number(value) * 100) / 100;

const MAX_SUMBER_LENGTH = 200;
const clipText = (value, maxLength) =>
  value && value.length > maxLength
    ? `${value.slice(0, maxLength - 3)}...`
    : value;

/**
 * Mengubah item permintaan menjadi daftar operasi pemecahan (repack) yang seragam.
 * Mendukung dua bentuk payload:
 *  - Mode kemasan: { sku: <SKU kemasan>, jenis: 'repack', qty }
 *  - Mode induk  : { sku: <SKU induk>, jenis: 'repack', repackItems: [{ skuKemasan, qtyKemasan }] }
 */
const expandRepackItem = (item) => {
  if (item.repackItems && item.repackItems.length > 0) {
    return item.repackItems.map((sub) => ({
      skuKemasan: sub.skuKemasan,
      qtyKemasan: sub.qtyKemasan,
      skuIndukDiminta: item.sku,
    }));
  }

  return [
    { skuKemasan: item.sku, qtyKemasan: item.qty, skuIndukDiminta: null },
  ];
};

const createBatchMovementsInTransaction = async ({ tanggal, items }, client) => {
  // 1. Kumpulkan semua SKU yang disebut di payload (termasuk kemasan repack).
  const requestedSkus = new Set();
  items.forEach((item) => {
    requestedSkus.add(item.sku);
    if (item.jenis === 'SPLIT') {
      expandRepackItem(item).forEach((op) => requestedSkus.add(op.skuKemasan));
    }
  });

  const initialProducts = await stockRepository.findProductsBySkus([
    ...requestedSkus,
  ], client);
  const productMap = new Map(initialProducts.map((p) => [p.sku, p]));

  const ensureActiveProduct = (sku, label = 'Produk') => {
    const product = productMap.get(sku);
    if (!product) {
      throw new NotFoundError(`${label} dengan SKU ${sku} tidak ditemukan`);
    }
    if (!product.is_active) {
      throw new InvariantError(`${label} ${sku} sudah nonaktif (discontinue)`);
    }
    return product;
  };

  requestedSkus.forEach((sku) => ensureActiveProduct(sku));

  // 2. Validasi konfigurasi repack & paket, kumpulkan SKU induk / komponen tambahan.
  const extraParentSkus = new Set();
  const bundleSkus = new Set();

  items.forEach((item) => {
    const product = productMap.get(item.sku);

    if (item.jenis === 'SPLIT') {
      expandRepackItem(item).forEach((op) => {
        const kemasan = productMap.get(op.skuKemasan);
        if (
          !kemasan.sku_induk ||
          !kemasan.faktor_ke_induk ||
          Number(kemasan.faktor_ke_induk) <= 0
        ) {
          throw new InvariantError(
            `Produk ${kemasan.sku} tidak memiliki konfigurasi bahan induk pemecahan`
          );
        }
        if (op.skuIndukDiminta && kemasan.sku_induk !== op.skuIndukDiminta) {
          throw new InvariantError(
            `Produk ${kemasan.sku} bukan hasil pemecahan dari ${op.skuIndukDiminta}`
          );
        }
        if (!productMap.has(kemasan.sku_induk)) {
          extraParentSkus.add(kemasan.sku_induk);
        }
      });
    }

    if (item.jenis === 'ASSEMBLE') {
      if (!product.is_bundle) {
        throw new InvariantError(
          `Produk ${item.sku} bukan produk paket (bundle)`
        );
      }
      bundleSkus.add(product.sku);
    }
  });

  if (extraParentSkus.size > 0) {
    const parentProducts = await stockRepository.findProductsBySkus([
      ...extraParentSkus,
    ], client);
    parentProducts.forEach((p) => productMap.set(p.sku, p));
    extraParentSkus.forEach((parentSku) =>
      ensureActiveProduct(parentSku, 'Produk induk')
    );
  }

  const bundleComponentsMap = new Map();
  const componentSkus = [];

  if (bundleSkus.size > 0) {
    const components = await stockRepository.findBundleComponentsBySkus([
      ...bundleSkus,
    ], client);

    components.forEach((comp) => {
      if (!comp.komponen_aktif) {
        throw new InvariantError(
          `Komponen paket ${comp.sku_komponen} pada paket ${comp.sku_paket} sudah nonaktif`
        );
      }
      if (!bundleComponentsMap.has(comp.sku_paket)) {
        bundleComponentsMap.set(comp.sku_paket, []);
      }
      bundleComponentsMap.get(comp.sku_paket).push(comp);
      componentSkus.push(comp.sku_komponen);
    });

    bundleSkus.forEach((bSku) => {
      if (!bundleComponentsMap.has(bSku)) {
        throw new InvariantError(
          `Komponen untuk paket ${bSku} belum dikonfigurasi`
        );
      }
    });
  }

  // 3. Simulasikan saldo agar mutasi keluar tidak membuat stok negatif.
  const allInvolvedSkus = [
    ...new Set([...productMap.keys(), ...componentSkus]),
  ];
  await stockRepository.lockStockImportMovements(
    allInvolvedSkus.map((sku) => ({ tanggal, sku })), client);
  const currentStocks =
    await stockRepository.findCurrentStocksBySkus(allInvolvedSkus, client);
  const simulatedStockMap = new Map(
    currentStocks.map((s) => [s.sku, Number(s.stok)])
  );

  const getSimStock = (sku) => simulatedStockMap.get(sku) || 0;
  const adjustSimStock = (sku, delta) => {
    const nextVal = round2(getSimStock(sku) + delta);
    if (nextVal < 0) {
      throw new InvariantError(
        `Stok ${sku} tidak mencukupi (tersedia: ${getSimStock(sku)}, dibutuhkan: ${Math.abs(delta)})`
      );
    }
    simulatedStockMap.set(sku, nextVal);
  };

  const movementsToInsert = [];
  const pushMovement = (sku, jenis, qty, ref, sumber) => {
    movementsToInsert.push({
      tanggal,
      sku,
      jenis,
      qty: round2(qty),
      ref,
      sumber: clipText(sumber, MAX_SUMBER_LENGTH),
    });
  };

  let repackOperations = 0;
  let assembleOperations = 0;
  // Token unik per permintaan agar riwayat dapat mengelompokkan satu kali simpan.
  const batchRefPrefix = `BATCH-${tanggal}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

  items.forEach((item, idx) => {
    const product = productMap.get(item.sku);
    const qty = round2(item.qty);
    const { catatan } = item;
    const itemRef = `${batchRefPrefix}-${idx + 1}`;

    switch (item.jenis) {
      case 'RESTOCK_IN':
        adjustSimStock(product.sku, qty);
        pushMovement(
          product.sku,
          'RESTOCK_IN',
          qty,
          itemRef,
          catatan || 'Restok manual'
        );
        break;

      case 'RETURN_IN':
        adjustSimStock(product.sku, qty);
        pushMovement(
          product.sku,
          'RETURN_IN',
          qty,
          itemRef,
          catatan || 'Retur barang masuk'
        );
        break;

      case 'DAMAGED_OUT':
        adjustSimStock(product.sku, -qty);
        pushMovement(
          product.sku,
          'DAMAGED_OUT',
          -qty,
          itemRef,
          catatan || 'Barang rusak / susut'
        );
        break;

      case 'SPLIT':
        expandRepackItem(item).forEach((op) => {
          const kemasan = productMap.get(op.skuKemasan);
          const qtyKemasan = round2(op.qtyKemasan);
          const qtyInduk = round2(qtyKemasan * Number(kemasan.faktor_ke_induk));

          adjustSimStock(kemasan.sku_induk, -qtyInduk);
          adjustSimStock(kemasan.sku, qtyKemasan);

          pushMovement(
            kemasan.sku_induk,
            'SPLIT_OUT',
            -qtyInduk,
            itemRef,
            catatan || `Pemecahan ke ${kemasan.sku}`
          );
          pushMovement(
            kemasan.sku,
            'SPLIT_IN',
            qtyKemasan,
            itemRef,
            catatan || `Pemecahan dari ${kemasan.sku_induk}`
          );
          repackOperations += 1;
        });
        break;

      case 'ASSEMBLE':
        bundleComponentsMap.get(product.sku).forEach((comp) => {
          const compOut = round2(qty * Number(comp.qty_komponen_per_paket));
          adjustSimStock(comp.sku_komponen, -compOut);
          pushMovement(
            comp.sku_komponen,
            'ASSEMBLE_OUT',
            -compOut,
            itemRef,
            catatan || `Perakitan paket ${product.sku}`
          );
        });
        adjustSimStock(product.sku, qty);
        pushMovement(
          product.sku,
          'ASSEMBLE_IN',
          qty,
          itemRef,
          catatan || `Hasil perakitan paket ${product.sku}`
        );
        assembleOperations += 1;
        break;

      default:
        throw new InvariantError(`Jenis mutasi "${item.jenis}" tidak didukung`);
    }
  });

  const { insertedRows, updatedStocks } =
    await stockRepository.insertStockMovementsBatch(movementsToInsert, client);

  return {
    summary: {
      totalMovementsCreated: insertedRows.length,
      repackOperations,
      assembleOperations,
    },
    movements: insertedRows.map((row) => ({
      movementId: Number(row.movement_id),
      tanggal: row.tanggal,
      sku: row.sku,
      jenis: row.jenis,
      qty: Number(row.qty),
      ref: row.ref,
      sumber: row.sumber,
    })),
    updatedStocks: updatedStocks.map((s) => ({
      sku: s.sku,
      currentStock: Number(s.stok),
    })),
  };
};

const createBatchMovements = (payload) =>
  stockRepository.withStockMutationTransaction((client) =>
    createBatchMovementsInTransaction(payload, client));

const getOpnameSheet = async ({ level, search }) => {
  const rows = await stockRepository.findOpnameSheet({ level, search });

  const items = rows.map((row) => {
    const isInduk = level === 'induk';
    const isiPerKarung = isInduk ? Number(row.isi_per_pembelian) || 50 : null;
    const satuanTampil = isInduk ? 'karung' : row.satuan_stok;
    const stokSistemBase = Number(row.stok_sistem);
    const stokSistemTampil = isInduk
      ? Number((stokSistemBase / isiPerKarung).toFixed(4))
      : stokSistemBase;

    return {
      sku: row.sku,
      productId: Number(row.product_id),
      nama: row.nama,
      kategori: row.kategori,
      isSellable: Boolean(row.is_sellable),
      isBundle: Boolean(row.is_bundle),
      isIndukPemecahan: Boolean(row.is_induk_pemecahan),
      satuanStok: row.satuan_stok,
      satuanTampil,
      isiPerKarung,
      stokSistem: stokSistemBase,
      stokSistemTampil,
      tanggalOpnameTerakhir: row.tanggal_opname_terakhir || null,
      stokFisikTerakhir: toNullableNumber(row.stok_fisik_terakhir),
      selisihTerakhir: toNullableNumber(row.selisih_terakhir),
      alasanSelisihTerakhir: row.alasan_selisih_terakhir || null,
    };
  });

  return {
    level,
    totalItems: items.length,
    items,
  };
};

const getOpnameHistory = async ({ sku, tanggal, limit, offset }) => {
  const [rows, total] = await Promise.all([
    stockRepository.findOpnameHistory({ sku, tanggal, limit, offset }),
    stockRepository.countOpnameHistory({ sku, tanggal }),
  ]);

  const data = rows.map((row) => ({
    tanggal: row.tanggal,
    sku: row.sku,
    namaProduk: row.nama_produk,
    isIndukPemecahan: Boolean(row.is_induk_pemecahan),
    isiPerKarung: row.is_induk_pemecahan
      ? Number(row.isi_per_pembelian) || 50
      : null,
    stokFisik: Number(row.stok_fisik),
    stokSistem: Number(row.stok_sistem),
    selisih: Number(row.selisih),
    satuanStok: row.satuan_stok,
    alasanSelisih: row.alasan_selisih || null,
    catatan: row.catatan || null,
    aturanSku: row.aturan_sku || null,
    berkas: row.berkas || null,
    batchId: toNullableNumber(row.batch_id),
  }));

  return {
    data,
    meta: {
      limit,
      offset,
      total,
    },
  };
};

const submitStockOpnameInTransaction = async ({ tanggal, level, items }, client) => {
  const skus = [...new Set(items.map((item) => item.sku))];
  await stockRepository.lockStockImportMovements(
    skus.map((sku) => ({ tanggal, sku })), client);
  const products = await stockRepository.findProductsBySkus(skus, client);
  const productMap = new Map(products.map((p) => [p.sku, p]));

  skus.forEach((sku) => {
    const product = productMap.get(sku);
    if (!product) {
      throw new NotFoundError(`Produk dengan SKU ${sku} tidak ditemukan`);
    }
    if (!product.is_active) {
      throw new InvariantError(`Produk ${sku} sudah nonaktif (discontinue)`);
    }
    if (level === 'induk' && !product.is_induk_pemecahan) {
      throw new InvariantError(`SKU ${sku} bukan bahan induk pemecahan`);
    }
    if (level === 'sku' && product.is_induk_pemecahan) {
      throw new InvariantError(
        `SKU ${sku} adalah bahan induk; gunakan level "induk"`
      );
    }
  });

  const duplicateOpnameSkus = await stockRepository.findExistingOpnameOnDate(
    tanggal,
    skus,
    client
  );
  if (duplicateOpnameSkus.length > 0) {
    throw new InvariantError(
      `Stok opname pada tanggal ${tanggal} sudah pernah dicatat untuk SKU: ${duplicateOpnameSkus.join(', ')}`
    );
  }

  const currentStocks = await stockRepository.findCurrentStocksBySkus(skus, client);
  const stockMap = new Map(currentStocks.map((s) => [s.sku, Number(s.stok)]));

  const entries = items.map((item) => {
    const product = productMap.get(item.sku);
    const stokSistem = stockMap.get(item.sku) || 0;
    const isiPerKarung = Number(product.isi_per_pembelian) || 50;
    const stokFisik = round2(
      level === 'induk'
        ? Number(item.stokFisik) * isiPerKarung
        : Number(item.stokFisik)
    );
    const selisih = round2(stokFisik - stokSistem);
    const alasanSelisih = item.alasanSelisih
      ? String(item.alasanSelisih).trim()
      : null;
    const catatan = item.catatan ? String(item.catatan).trim() : null;

    if (selisih !== 0 && !alasanSelisih) {
      throw new InvariantError(
        `Alasan selisih wajib diisi untuk SKU ${item.sku} karena terdapat selisih stok (${selisih})`
      );
    }

    const labelAlasan = alasanSelisih || 'Sesuai';
    const sumber = clipText(
      catatan
        ? `Stok Opname (${labelAlasan}): ${catatan}`
        : `Stok Opname (${labelAlasan})`,
      MAX_SUMBER_LENGTH
    );

    return {
      sku: item.sku,
      stokFisik,
      stokSistem,
      selisih,
      satuanStok: product.satuan_stok,
      catatan,
      alasanSelisih,
      aturanSku: level === 'induk' ? 'INDUK_KARUNG' : 'SKU_SATUAN',
      ref: `OPNAME-${tanggal}-${item.sku}`,
      sumber,
    };
  });

  const { insertedOpnames, insertedAdjustments } =
    await stockRepository.saveOpnameSession({
      tanggal,
      entries,
    }, client);

  return {
    tanggal,
    level,
    summary: {
      totalChecked: insertedOpnames.length,
      totalWithDiscrepancy: insertedAdjustments.length,
      totalMatched: insertedOpnames.length - insertedAdjustments.length,
    },
    opnames: insertedOpnames.map((row) => ({
      tanggal: row.tanggal,
      sku: row.sku,
      stokFisik: Number(row.stok_fisik),
      stokSistem: Number(row.stok_sistem),
      selisih: Number(row.selisih),
      satuanStok: row.satuan_stok,
      alasanSelisih: row.alasan_selisih || null,
      catatan: row.catatan || null,
    })),
    adjustments: insertedAdjustments.map((adj) => ({
      movementId: Number(adj.movement_id),
      tanggal: adj.tanggal,
      sku: adj.sku,
      jenis: adj.jenis,
      qty: Number(adj.qty),
      ref: adj.ref,
      sumber: adj.sumber,
    })),
  };
};

const submitStockOpname = (payload) =>
  stockRepository.withStockMutationTransaction((client) =>
    submitStockOpnameInTransaction(payload, client));

const IMPORT_REF_PREFIX = 'IMPORT-';
const IMPORT_DEFAULT_SUMBER_PREFIX = 'Import Berkas (';

const movementFingerprint = ({ tanggal, sku, jenis, qty, note }) =>
  `${tanggal}|${sku}|${jenis}|${round2(qty)}|${String(note || '')
    .trim()
    .toLowerCase()}`;

// Baris import tanpa catatan disimpan dengan sumber default "Import Berkas (<nama berkas>)".
// Saat membandingkan, sumber default itu dianggap sebagai catatan kosong agar
// unggahan ulang berkas yang sama (walau beda nama berkas) tetap terdeteksi duplikat.
const noteFromStoredMovement = (movement) => {
  const ref = String(movement.ref || '');
  const sumber = String(movement.sumber || '');
  if (
    ref.startsWith(IMPORT_REF_PREFIX) &&
    sumber.startsWith(IMPORT_DEFAULT_SUMBER_PREFIX)
  ) {
    return '';
  }
  return sumber;
};

/**
 * Memisahkan baris import menjadi baris unik dan duplikat
 * (duplikat di dalam berkas yang sama ataupun sudah tercatat di database).
 */
const splitDuplicateImportRows = async (rows, executor) => {
  if (rows.length === 0) {
    return { uniqueRows: [], duplicateRows: [] };
  }

  const dates = rows.map((r) => r.tanggal).sort();
  const existingMovements =
    await stockRepository.findExistingStockMovementsForDedup(
      {
        minDate: dates[0],
        maxDate: dates[dates.length - 1],
        skus: [...new Set(rows.map((r) => r.sku))],
      },
      executor
    );

  const dbFingerprints = new Set(
    existingMovements.map((m) =>
      movementFingerprint({ ...m, note: noteFromStoredMovement(m) })
    )
  );
  const fileFingerprints = new Set();
  const uniqueRows = [];
  const duplicateRows = [];

  rows.forEach((row) => {
    const fingerprint = movementFingerprint({ ...row, note: row.catatan });

    if (fileFingerprints.has(fingerprint)) {
      duplicateRows.push({
        row,
        reason: 'Baris duplikat di dalam berkas yang sama',
      });
    } else if (dbFingerprints.has(fingerprint)) {
      duplicateRows.push({
        row,
        reason: 'Mutasi identik sudah tercatat di database',
      });
    } else {
      fileFingerprints.add(fingerprint);
      uniqueRows.push(row);
    }
  });

  return { uniqueRows, duplicateRows };
};

const persistStockImportPreview = async (previewData, user) => {
  const userId = Number(user && user.id);
  const username = String(
    user && user.username ? user.username : ''
  ).trim();

  if (
    !Number.isSafeInteger(userId) ||
    userId <= 0 ||
    !username
  ) {
    throw new AuthenticationError(
      'Sesi pengguna tidak valid. Silakan login kembali.'
    );
  }

  const previewId = crypto.randomUUID();

  const savedPreview = await stockRepository.saveStockImportPreview({
    previewId,
    requestedByUserId: userId,
    requestedByUsername: username,
    fileName: previewData.fileName,
    previewData,
    expiresInMinutes: 15,
  });

  return {
    ...previewData,
    previewId: savedPreview.preview_id,
    expiresAt: savedPreview.expires_at,
  };
};

const TRANSFER_SHEET_ORDER = { 'Masuk Keluar': 0, Pemecahan: 1, 'Rakit Paket': 2 };
const transferIssue = (field, message) => ({
  field, code: 'EXPRESS_VALIDATION', message,
});
const positiveQuantity = (value) =>
  value !== null && value !== '' && Number.isFinite(Number(value)) && Number(value) > 0;
const transferPlanKey = ({ tanggal, sku, jenis, qty }) =>
  JSON.stringify([tanggal, sku, jenis, Number(qty)]);
const movementCounts = (movements, keyForMovement) => {
  const counts = new Map();
  movements.forEach((movement) => {
    const key = keyForMovement(movement);
    counts.set(key, (counts.get(key) || 0) + 1);
  });
  return counts;
};
const sameCounts = (left, right) =>
  left.size === right.size && [...left].every(([key, count]) => right.get(key) === count);
const overlapsCounts = (left, right) =>
  [...left].some(([key]) => right.has(key));

const transferNote = (operationType, movement, value) => {
  if (value.catatan) return value.catatan;
  if (operationType === 'SPLIT') {
    return movement.jenis === 'SPLIT_OUT'
      ? `Pemecahan ke ${value.sku_hasil}` : `Pemecahan dari ${value.sku_induk}`;
  }
  return movement.jenis === 'ASSEMBLE_OUT'
    ? `Perakitan paket ${value.sku_paket}` : `Hasil perakitan paket ${value.sku_paket}`;
};

const transferOperation = (row, operationType) => ({
    source: { sheetName: row.sheet, rowNumber: row.rowNumber },
    operationType,
    fastApiStatus: row.status,
    status: row.status,
    reason: row.reason,
    values: row.values,
    rawValues: row.rawValues,
    movements: row.movements.map((movement) => ({
      ...movement,
      catatan: transferNote(operationType, movement, row.values),
    })),
    errors: [...row.errors],
    warnings: [...row.warnings],
    suggestions: [...row.suggestions],
});

const rejectTransferOperation = (operation, field, message, status = 'invalid') => {
  const target = operation;
  target.status = status;
  target.reason = message;
  target.errors.push(transferIssue(field, message));
};

const validateTransferOperation = (operation, products, componentsByBundle) => {
  if (operation.status !== 'valid') return;
  const value = operation.values;
  const { tanggal } = value;
  if (!isValidIsoDate(tanggal)) {
    rejectTransferOperation(operation, 'tanggal', 'Tanggal operasi tidak valid');
    return;
  }
  if (operation.movements.some((movement) =>
    String(movement.catatan || '').length > MAX_SUMBER_LENGTH)) {
    rejectTransferOperation(operation, 'catatan', 'Catatan mutasi maksimal 200 karakter');
    return;
  }
  const getProduct = (sku, field) => {
    const product = products.get(String(sku || '').toUpperCase());
    if (!product) throw new Error(`${field} tidak ditemukan di katalog`);
    if (!product.is_active) throw new Error(`${field} sudah nonaktif`);
    return product;
  };

  try {
    let expected;
    if (operation.operationType === 'SPLIT') {
      const parent = getProduct(value.sku_induk, 'Barang induk');
      const result = getProduct(value.sku_hasil, 'SKU hasil');
      if (!parent.is_induk_pemecahan) throw new Error('Produk induk bukan barang induk pemecahan');
      if (result.sku_induk !== parent.sku) throw new Error('Relasi SKU hasil dan barang induk tidak sesuai');
      if (!positiveQuantity(result.faktor_ke_induk)) throw new Error('Faktor konversi SKU hasil tidak valid');
      if (!positiveQuantity(value.jumlah_kemasan)) throw new Error('Jumlah kemasan tidak valid');
      const qtyInduk = round2(Number(value.jumlah_kemasan) * Number(result.faktor_ke_induk));
      const qtyHasil = round2(value.jumlah_kemasan);
      if (!Number.isFinite(qtyInduk) || !Number.isFinite(qtyHasil) ||
        qtyInduk <= 0 || qtyHasil <= 0) throw new Error('Hasil konversi mutasi tidak valid');
      expected = [
        { tanggal, sku: parent.sku, jenis: 'SPLIT_OUT', qty: -qtyInduk },
        { tanggal, sku: result.sku, jenis: 'SPLIT_IN', qty: qtyHasil },
      ];
    } else {
      const bundle = getProduct(value.sku_paket, 'SKU paket');
      if (!bundle.is_bundle) throw new Error('Produk bukan bundle');
      if (!positiveQuantity(value.jumlah_paket)) throw new Error('Jumlah paket tidak valid');
      const components = componentsByBundle.get(bundle.sku) || [];
      if (components.length === 0) throw new Error('Komponen bundle belum dikonfigurasi');
      expected = components.map((component) => {
        const product = getProduct(component.sku_komponen, 'Komponen paket');
        if (!component.komponen_aktif || !positiveQuantity(component.qty_komponen_per_paket)) {
          throw new Error('Komponen paket atau rasio kebutuhan tidak valid');
        }
        const qty = round2(Number(value.jumlah_paket) * Number(component.qty_komponen_per_paket));
        if (!Number.isFinite(qty) || qty <= 0) throw new Error('Hasil perhitungan komponen tidak valid');
        return { tanggal, sku: product.sku, jenis: 'ASSEMBLE_OUT', qty: -qty };
      });
      const bundleQty = round2(value.jumlah_paket);
      if (!Number.isFinite(bundleQty) || bundleQty <= 0) throw new Error('Hasil perhitungan paket tidak valid');
      expected.push({ tanggal, sku: bundle.sku, jenis: 'ASSEMBLE_IN', qty: bundleQty });
    }
    const actualCounts = movementCounts(operation.movements, transferPlanKey);
    const expectedCounts = movementCounts(expected, transferPlanKey);
    if (!sameCounts(actualCounts, expectedCounts)) {
      throw new Error('Rencana mutasi FastAPI tidak sesuai dengan konfigurasi produk Express');
    }
  } catch (error) {
    rejectTransferOperation(operation, 'movements', error.message);
  }
};

const transferFingerprint = (movement) =>
  movementFingerprint({ ...movement, note: movement.catatan });
const storedTransferFingerprint = (movement) =>
  movementFingerprint({ ...movement, note: noteFromStoredMovement(movement) });

const classifyTransferDuplicates = async (operations, executor) => {
  const candidates = operations.filter((operation) => operation.status === 'valid');
  if (candidates.length === 0) return;
  const dates = candidates.map((operation) => operation.values.tanggal).sort();
  const skus = [...new Set(candidates.flatMap((operation) =>
    operation.movements.map((movement) => movement.sku)))];
  const matchingRows = await stockRepository.findExistingStockMovementsForDedup({
    minDate: dates[0], maxDate: dates[dates.length - 1], skus,
  }, executor);
  const refs = [...new Set(matchingRows.map((row) => String(row.ref || '')).filter(Boolean))];
  const completeRows = refs.length > 0
    ? await stockRepository.findStockMovementsByRefs(refs, executor) : [];
  const groups = new Map();
  completeRows.forEach((row) => {
    if (!groups.has(row.ref)) groups.set(row.ref, []);
    groups.get(row.ref).push(row);
  });
  const ungrouped = matchingRows.filter((row) => !row.ref || !groups.has(row.ref));
  const consumed = new Set();
  candidates.forEach((operation) => {
    const fingerprints = movementCounts(operation.movements, transferFingerprint);
    const exactRef = [...groups].find(([ref, rows]) =>
      !consumed.has(ref) && sameCounts(fingerprints, movementCounts(rows, storedTransferFingerprint)));
    if (exactRef) {
      consumed.add(exactRef[0]);
      const target = operation;
      target.status = 'duplicate';
      target.reason = `Operasi identik sudah tercatat dengan referensi ${exactRef[0]}`;
      return;
    }
    const partial = [...groups].some(([ref, rows]) => !consumed.has(ref) &&
      overlapsCounts(fingerprints, movementCounts(rows, storedTransferFingerprint))) ||
      ungrouped.some((row) => fingerprints.has(storedTransferFingerprint(row)));
    if (partial) {
      rejectTransferOperation(operation, 'movements',
        'Sebagian mutasi cocok dengan transaksi tersimpan; operasi perlu diperiksa', 'conflict');
    }
  });
};

const simulateTransferStock = async (operations, validRows, rejectedRows, executor) => {
  const events = [
    ...validRows.map((row) => ({
      tanggal: row.tanggal,
      sheetName: 'Masuk Keluar',
      rowNumber: row.rowNumber,
      movements: [{ sku: row.sku, qty: row.qty }],
      row,
    })),
    ...operations.filter((operation) => operation.status === 'valid').map((operation) => ({
      tanggal: operation.values.tanggal,
      sheetName: operation.source.sheetName,
      rowNumber: operation.source.rowNumber,
      movements: operation.movements,
      operation,
    })),
  ];
  if (events.length === 0) return;
  const skus = [...new Set(events.flatMap((event) =>
    event.movements.map((movement) => movement.sku)))];
  const stocks = await stockRepository.findCurrentStocksBySkus(skus, executor);
  const balance = new Map(stocks.map((stock) => [stock.sku, Number(stock.stok)]));
  events.sort((left, right) =>
    left.tanggal.localeCompare(right.tanggal) ||
    TRANSFER_SHEET_ORDER[left.sheetName] - TRANSFER_SHEET_ORDER[right.sheetName] ||
    left.rowNumber - right.rowNumber);
  const rejectEvent = (event, message) => {
    if (event.operation) {
      rejectTransferOperation(event.operation, 'stock', message);
      return;
    }
    const index = validRows.indexOf(event.row);
    validRows.splice(index, 1);
    rejectedRows.push({
      rowNumber: event.rowNumber,
      rawText: [event.row.tanggal, event.row.sku, event.row.jenis,
        event.row.qty, event.row.catatan].filter((value) => value !== null).join(' | '),
      reason: message,
    });
  };
  events.forEach((event) => {
    const outgoing = new Map();
    event.movements.filter((movement) => movement.qty < 0).forEach((movement) => {
      outgoing.set(movement.sku, (outgoing.get(movement.sku) || 0) - movement.qty);
    });
    const shortage = [...outgoing].find(([sku, needed]) =>
      !Number.isFinite(balance.get(sku) === undefined ? 0 : balance.get(sku)) ||
      (balance.get(sku) || 0) < 0 ||
      (balance.get(sku) || 0) < needed);
    if (shortage) {
      rejectEvent(event, `Stok ${shortage[0]} tidak mencukupi: dibutuhkan ${shortage[1]}, tersedia ${balance.get(shortage[0]) || 0}`);
      return;
    }
    const negativeStartingStock = event.movements.some((movement) =>
      !Number.isFinite(balance.get(movement.sku) === undefined ? 0 : balance.get(movement.sku)) ||
      (balance.get(movement.sku) || 0) < 0);
    if (negativeStartingStock) {
      rejectEvent(event, 'Saldo stok awal tidak valid untuk operasi');
      return;
    }
    const nextBalances = new Map();
    event.movements.forEach((movement) => {
      const previous = nextBalances.has(movement.sku)
        ? nextBalances.get(movement.sku) : (balance.get(movement.sku) || 0);
      nextBalances.set(movement.sku, round2(previous + movement.qty));
    });
    if ([...nextBalances.values()].some((value) => !Number.isFinite(value) || value < 0)) {
      rejectEvent(event, 'Saldo hasil simulasi tidak valid');
      return;
    }
    nextBalances.forEach((value, sku) => balance.set(sku, value));
  });
};

const revalidateTransferProducts = async (operations, executor) => {
  const valid = operations.filter((operation) => operation.status === 'valid');
  if (valid.length > 0) {
    const referencedSkus = [...new Set(valid.flatMap((operation) =>
      operation.operationType === 'SPLIT'
        ? [operation.values.sku_induk, operation.values.sku_hasil]
        : [operation.values.sku_paket]).filter(Boolean))];
    const bundleSkus = [...new Set(valid
      .filter((operation) => operation.operationType === 'ASSEMBLE')
      .map((operation) => operation.values.sku_paket).filter(Boolean))];
    const [initialProducts, components] = await Promise.all([
      stockRepository.findProductsBySkus(referencedSkus, executor),
      bundleSkus.length > 0 ? stockRepository.findBundleComponentsBySkus(bundleSkus, executor) : [],
    ]);
    const products = new Map(initialProducts.map((product) => [product.sku.toUpperCase(), product]));
    const componentSkus = [...new Set(components.map((component) => component.sku_komponen))]
      .filter((sku) => !products.has(sku.toUpperCase()));
    if (componentSkus.length > 0) {
      const extraProducts = await stockRepository.findProductsBySkus(componentSkus, executor);
      extraProducts.forEach((product) => products.set(product.sku.toUpperCase(), product));
    }
    const componentsByBundle = new Map();
    components.forEach((component) => {
      if (!componentsByBundle.has(component.sku_paket)) componentsByBundle.set(component.sku_paket, []);
      componentsByBundle.get(component.sku_paket).push(component);
    });
    valid.forEach((operation) => validateTransferOperation(operation, products, componentsByBundle));
  }
};

const processTransferOperations = async (processed, validRows, rejectedRows) => {
  const splitRows = processed.splitRows || [];
  const assemblyRows = processed.assemblyRows || [];
  const operations = [
    ...splitRows.map((row) => transferOperation(row, 'SPLIT')),
    ...assemblyRows.map((row) => transferOperation(row, 'ASSEMBLE')),
  ];
  await revalidateTransferProducts(operations);
  await classifyTransferDuplicates(operations);
  if (operations.length > 0) {
    await simulateTransferStock(operations, validRows, rejectedRows);
  }
  const accepted = operations.filter((operation) => operation.status === 'valid');
  return {
    splitRows: operations.filter((operation) => operation.operationType === 'SPLIT'),
    assemblyRows: operations.filter((operation) => operation.operationType === 'ASSEMBLE'),
    summary: {
      totalOperations: operations.length,
      validOperations: accepted.length,
      invalidOperations: operations.filter((operation) => operation.status === 'invalid').length,
      duplicateOperations: operations.filter((operation) => operation.status === 'duplicate').length,
      conflictOperations: operations.filter((operation) => operation.status === 'conflict').length,
      movementCount: accepted.reduce((count, operation) => count + operation.movements.length, 0),
      incomingMovements: accepted.reduce((count, operation) =>
        count + operation.movements.filter((movement) => movement.qty > 0).length, 0),
      outgoingMovements: accepted.reduce((count, operation) =>
        count + operation.movements.filter((movement) => movement.qty < 0).length, 0),
    },
  };
};

const summarizeTransferSheet = (rows) => ({
  totalRows: rows.length,
  valid: rows.filter((row) => row.status === 'valid').length,
  invalid: rows.filter((row) => row.status === 'invalid' || row.status === 'conflict').length,
  duplicate: rows.filter((row) => row.status === 'duplicate').length,
  rowsWithWarnings: rows.filter((row) => row.warnings.length > 0).length,
  movements: rows.filter((row) => row.status === 'valid')
    .reduce((count, row) => count + row.movements.length, 0),
});


const previewStockImport = async (file, user) => {
  if (!file) {
    throw new InvariantError('Berkas import stok wajib diunggah');
  }

  const template = /\.xlsx?$/i.test(file.originalname || '')
    ? parseStockTemplate(file)
    : null;

  // Tahap 1: Kirim file ke Data Processing.
  // Masuk Keluar dinormalisasi, sedangkan dua sheet transfer diteruskan.
  const processed = await dataProcessingClient.previewStockImport(
    template ? template.processingFile : file
  );

  const rawRows = Array.isArray(processed.rows) ? processed.rows : [];
  const splitRows = processed.splitRows || [];
  const assemblyRows = processed.assemblyRows || [];
  const fileName = file.originalname || processed.fileName || 'import_stok.csv';

  // Pastikan seluruh baris dari workbook dikembalikan Data Processing.
  if (
    template &&
    [
      [template.sheets['Masuk Keluar'], rawRows],
      [template.sheets.Pemecahan, splitRows],
      [template.sheets['Rakit Paket'], assemblyRows],
    ].some(
      ([source, returned]) =>
        source.length !== returned.length ||
        source.some(
          (row) =>
            !returned.some((item) => item.rowNumber === row.rowNumber)
        )
    )
  ) {
    throw new ServiceUnavailableError(
      'Data Processing tidak mengembalikan seluruh baris sumber import stok.',
      502
    );
  }

  if (rawRows.length + splitRows.length + assemblyRows.length === 0) {
    throw new InvariantError(
      'Berkas tidak memiliki baris data untuk diproses'
    );
  }

  const candidateRows = [];
  const rejectedRows = [];

  // Tahap 2: Pisahkan error parsing dari baris yang dapat divalidasi.
  rawRows.forEach((sourceRow, idx) => {
    const rowNumber = Number.isInteger(sourceRow.rowNumber)
      ? sourceRow.rowNumber
      : idx + 2;

    const values =
      sourceRow.values && typeof sourceRow.values === 'object'
        ? sourceRow.values
        : {};

    const rawValues =
      sourceRow.rawValues && typeof sourceRow.rawValues === 'object'
        ? sourceRow.rawValues
        : {};

    const tanggal = String(
      values.tanggal === undefined || values.tanggal === null
        ? ''
        : values.tanggal
    ).trim();

    const rawIdentifier = String(
      values.sku || values.produk || values.namaProduk || ''
    ).trim();

    const rawJenis = String(values.jenis || '').trim();
    const rawQty = values.qty;

    const catatan =
      values.catatan !== undefined && values.catatan !== null
        ? String(values.catatan).trim()
        : '';

    const getRawValue = (key, fallback) => {
      const value = rawValues[key];

      return value !== undefined && value !== null
        ? value
        : fallback;
    };

    const rawText = [
      getRawValue('tanggal', tanggal),
      getRawValue('sku', rawIdentifier),
      getRawValue('jenis', rawJenis),
      getRawValue('qty', rawQty),
      getRawValue('catatan', catatan),
    ]
      .filter(
        (value) =>
          value !== undefined &&
          value !== null &&
          String(value).trim() !== ''
      )
      .map(String)
      .join(' | ');

    const parsingErrors = Array.isArray(sourceRow.errors)
      ? sourceRow.errors
      : [];

    if (template && template.rowErrors.has(rowNumber)) {
      const combinedAdjustment =
        splitRows.length + assemblyRows.length > 0 &&
        ['ADJUSTMENT', 'PENYESUAIAN'].includes(
          String(values.jenis || '').trim().toUpperCase()
        );

      parsingErrors.push(
        ...template.rowErrors
          .get(rowNumber)
          .filter(
            (message) =>
              !combinedAdjustment || !message.startsWith('Jenis harus')
          )
          .map((message) => ({ message }))
      );
    }

    // Baris dengan error FastAPI tidak boleh masuk ke validasi bisnis.
    if (parsingErrors.length > 0) {
      const reason = parsingErrors
        .map((error) => {
          const field = error.field ? `${error.field}: ` : '';
          const message =
            error.message || error.code || 'Data tidak valid';

          return `${field}${message}`;
        })
        .join('; ');

      rejectedRows.push({
        rowNumber,
        rawText,
        reason,
      });

      return;
    }

    candidateRows.push({
      rowNumber,
      tanggal,
      identifier: rawIdentifier,
      jenis: rawJenis,
      qty: rawQty,
      catatan: catatan || null,
      rawText,
    });
  });

  // Tahap 3: Siapkan SKU dan nama produk untuk pencarian katalog.
  const upperSkus = [];
  const lowerTexts = [];

  candidateRows.forEach((row) => {
    if (row.identifier) {
      upperSkus.push(row.identifier.toUpperCase());
      lowerTexts.push(row.identifier.toLowerCase());
    }
  });

  // Tahap 4: Cari SKU langsung dan alias secara paralel.
  const [directProducts, aliases] = await Promise.all([
    upperSkus.length > 0
      ? stockRepository.findProductsBySkus([...new Set(upperSkus)])
      : [],
    lowerTexts.length > 0
      ? stockRepository.findProductAliasesByTexts([...new Set(lowerTexts)])
      : [],
  ]);

  const productMap = new Map(
    directProducts.map((product) => [
      product.sku.toUpperCase(),
      product,
    ])
  );

  const aliasMap = new Map(
    aliases.map((alias) => [
      alias.normalized_teks,
      alias.sku_hasil.toUpperCase(),
    ])
  );

  // Ambil produk hasil alias yang belum masuk productMap.
  const missingAliasSkus = [
    ...new Set(aliases.map((alias) => alias.sku_hasil.toUpperCase())),
  ].filter((sku) => !productMap.has(sku));

  if (missingAliasSkus.length > 0) {
    const aliasProducts =
      await stockRepository.findProductsBySkus(missingAliasSkus);

    aliasProducts.forEach((product) => {
      productMap.set(product.sku.toUpperCase(), product);
    });
  }

  // Tahap 5: Validasi bisnis tetap berada di Express.
  const candidateValidRows = [];

  candidateRows.forEach((row) => {
    const {
      rowNumber,
      tanggal,
      identifier,
      jenis: rawJenis,
      qty: rawQty,
      catatan,
      rawText,
    } = row;

    if (!isValidIsoDate(tanggal)) {
      rejectedRows.push({
        rowNumber,
        rawText,
        reason: `Format tanggal "${tanggal}" tidak valid (gunakan YYYY-MM-DD)`,
      });

      return;
    }

    const resolvedSkuKey = productMap.has(identifier.toUpperCase())
      ? identifier.toUpperCase()
      : aliasMap.get(identifier.toLowerCase());

    const product = resolvedSkuKey
      ? productMap.get(resolvedSkuKey)
      : null;

    if (!product) {
      rejectedRows.push({
        rowNumber,
        rawText,
        reason: `SKU "${identifier}" tidak ditemukan di katalog`,
      });

      return;
    }

    if (!product.is_active) {
      rejectedRows.push({
        rowNumber,
        rawText,
        reason: `Produk "${product.sku}" sudah nonaktif`,
      });

      return;
    }

    const normalizedJenis =
      IMPORT_MOVEMENT_ALIASES[rawJenis.toLowerCase()];

    if (!normalizedJenis) {
      rejectedRows.push({
        rowNumber,
        rawText,
        reason: `Jenis mutasi "${rawJenis}" tidak valid (gunakan: RESTOK, RETUR PEMBELI, RUSAK/KADALUARSA)`,
      });

      return;
    }

    const parsedQty = Number(rawQty);

    const templateSource = template
      ? template.rows.find((source) => source.rowNumber === rowNumber)
      : null;

    const sourceQty = String(
      templateSource ? templateSource.cells[3] : ''
    ).trim();

    const boughtInSacks = /^\d+(?:[.,]\d+)?\s+karung$/i.test(sourceQty);

    if (
      boughtInSacks &&
      (!product.is_induk_pemecahan ||
        !Number(product.isi_per_pembelian))
    ) {
      rejectedRows.push({
        rowNumber,
        rawText,
        reason:
          'Qty dalam karung hanya berlaku untuk SKU induk dengan isi per pembelian terdaftar',
      });

      return;
    }

    if (!Number.isFinite(parsedQty) || parsedQty === 0) {
      rejectedRows.push({
        rowNumber,
        rawText,
        reason: `Jumlah qty "${rawQty}" harus berupa angka tidak nol`,
      });

      return;
    }

    if (normalizedJenis !== 'ADJUSTMENT' && parsedQty < 0) {
      rejectedRows.push({
        rowNumber,
        rawText,
        reason: `Jumlah qty "${rawQty}" untuk jenis ${rawJenis} harus lebih besar dari 0`,
      });

      return;
    }

    const stockQty = boughtInSacks
      ? parsedQty * Number(product.isi_per_pembelian)
      : parsedQty;

    const signedQty =
      normalizedJenis === 'DAMAGED_OUT'
        ? -Math.abs(stockQty)
        : stockQty;

    let purchase = null;

    // Informasi harga dan supplier hanya diproses untuk RESTOK template.
    if (normalizedJenis === 'RESTOCK_IN' && templateSource) {
        const supplierCell = templateSource.cells[5];

        const supplierCode = String(
          supplierCell === null || supplierCell === undefined
            ? ''
            : supplierCell
        ).trim().toUpperCase();

      const purchasePrice = parsePurchasePrice(
        templateSource.cells[4]
      );

      if (!Number.isFinite(purchasePrice) || purchasePrice <= 0) {
        rejectedRows.push({
          rowNumber,
          rawText,
          reason: 'Harga beli satuan RESTOK tidak valid',
        });

        return;
      }

      if (!supplierCode) {
        rejectedRows.push({
          rowNumber,
          rawText,
          reason: 'Supplier wajib diisi untuk RESTOK',
        });

        return;
      }

      const purchasePricePerStockUnit = normalizePurchasePrice(
        purchasePrice,
        product.sku
      );

      purchase = {
        supplierCode,
        purchasePrice: Number(purchasePrice.toFixed(2)),
        purchasePricePerStockUnit,
      };
    }

    const purchaseNote = purchase
      ? [
          `Supplier: ${purchase.supplierCode}`,
          `Harga beli: ${purchase.purchasePrice}`,
          `Harga/unit stok: ${purchase.purchasePricePerStockUnit}`,
        ].join('; ')
      : '';

    const note = [catatan, purchaseNote]
      .filter(Boolean)
      .join('; ');

    if (note.length > 200) {
      rejectedRows.push({
        rowNumber,
        rawText,
        reason: 'Keterangan beserta informasi restok maksimal 200 karakter',
      });

      return;
    }

    candidateValidRows.push({
      rowNumber,
      tanggal,
      sku: product.sku,
      namaProduk: product.nama,
      satuanStok: product.satuan_stok,
      jenis: normalizedJenis,
      qty: signedQty,
      catatan: note || null,
      purchase,
      rawText,
    });
  });

  // Tahap 6: Pastikan supplier transaksi RESTOK terdaftar.
  const supplierCodes = [
    ...new Set(
      candidateValidRows
        .map((row) =>
          row.purchase ? row.purchase.supplierCode : null
        )
        .filter(Boolean)
    ),
  ];

  const supplierChecks = await Promise.all(
    supplierCodes.map(async (supplierCode) => [
      supplierCode,
      await productRepository.supplierExists(supplierCode),
    ])
  );

  const supplierStatus = new Map(supplierChecks);
  const supplierValidatedRows = [];

  candidateValidRows.forEach((row) => {
    const supplierCode = row.purchase
      ? row.purchase.supplierCode
      : null;

    if (supplierCode && !supplierStatus.get(supplierCode)) {
      rejectedRows.push({
        rowNumber: row.rowNumber,
        rawText: row.rawText,
        reason: `Supplier "${supplierCode}" tidak ditemukan dalam master supplier`,
      });

      return;
    }

    supplierValidatedRows.push(row);
  });

  // Tahap 7: Periksa duplikat di dalam file dan database.
  const { uniqueRows, duplicateRows: duplicates } =
    await splitDuplicateImportRows(supplierValidatedRows);

  const validRows = uniqueRows.map((row) => ({
    rowNumber: row.rowNumber,
    tanggal: row.tanggal,
    sku: row.sku,
    namaProduk: row.namaProduk,
    satuanStok: row.satuanStok,
    jenis: row.jenis,
    qty: row.qty,
    catatan: row.catatan,
    ...(row.purchase ? { purchase: row.purchase } : {}),
  }));

  const duplicateRows = duplicates.map(({ row, reason }) => ({
    rowNumber: row.rowNumber,
    rawText: row.rawText,
    reason,
  }));

  // Tahap 8: Proses operasi Pemecahan dan Rakit Paket.
  const transferOperations = await processTransferOperations(
    processed,
    validRows,
    rejectedRows
  );

  // Pertahankan format respons lama untuk frontend.
  return persistStockImportPreview(
    {
      fileName,
      summary: {
        totalRows: rawRows.length,
        readyCount: validRows.length,
        duplicateCount: duplicateRows.length,
        errorCount: rejectedRows.length,
      },
      validRows,
      duplicateRows,
      rejectedRows,
      headerMapping: processed.headerMapping || {},
      processingSummary: processed.summary,
      changeLog: processed.changeLog || [],
      transferOperations,
      transferSummary: {
        pemecahan: summarizeTransferSheet(transferOperations.splitRows),
        rakitPaket: summarizeTransferSheet(transferOperations.assemblyRows),
      },
      transferChangeLog: processed.transferChangeLog || [],
    },
    user
  );
};

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const validateTransferPreview = (previewData) => {
  if (!Object.hasOwn(previewData, 'transferOperations')) return null;
  const transfer = previewData.transferOperations;
  if (!isRecord(transfer) || !Array.isArray(transfer.splitRows) ||
    !Array.isArray(transfer.assemblyRows)) {
    throw new InvariantError('Struktur operasi transfer pada preview tidak valid');
  }
  const seenSources = new Set();
  const checkOperation = (operation, sheetName, operationType) => {
    if (!isRecord(operation) || !isRecord(operation.source) ||
      operation.source.sheetName !== sheetName ||
      !Number.isSafeInteger(operation.source.rowNumber) || operation.source.rowNumber < 1 ||
      operation.operationType !== operationType ||
      !['valid', 'invalid', 'duplicate', 'conflict'].includes(operation.status) ||
      !['valid', 'invalid', 'duplicate'].includes(operation.fastApiStatus) ||
      (operation.status === 'valid' && operation.fastApiStatus !== 'valid') ||
      !isRecord(operation.values) || typeof operation.values.tanggal !== 'string' ||
      !isRecord(operation.rawValues) || !Array.isArray(operation.movements) ||
      !Array.isArray(operation.errors) || !Array.isArray(operation.warnings) ||
      !Array.isArray(operation.suggestions) ||
      (operation.status === 'valid' && operation.movements.length === 0) ||
      operation.movements.some((movement) => !isRecord(movement) ||
        !isValidIsoDate(movement.tanggal) ||
        typeof movement.sku !== 'string' || !movement.sku.trim() ||
        !['SPLIT_OUT', 'SPLIT_IN', 'ASSEMBLE_OUT', 'ASSEMBLE_IN'].includes(movement.jenis) ||
        !Number.isFinite(movement.qty) || movement.qty === 0 ||
        typeof movement.catatan !== 'string' || movement.catatan.length > MAX_SUMBER_LENGTH)) {
      throw new InvariantError(`Operasi ${sheetName} pada preview tidak valid`);
    }
    const sourceKey = `${sheetName}:${operation.source.rowNumber}`;
    if (seenSources.has(sourceKey)) throw new InvariantError(`Baris sumber ${sourceKey} berulang`);
    seenSources.add(sourceKey);
    return structuredClone(operation);
  };
  return [
    ...transfer.splitRows.map((operation) => checkOperation(operation, 'Pemecahan', 'SPLIT')),
    ...transfer.assemblyRows.map((operation) => checkOperation(operation, 'Rakit Paket', 'ASSEMBLE')),
  ];
};

const transferRejectedRow = (operation) => {
  const values = operation.rawValues || operation.values;
  const details = operation.operationType === 'SPLIT'
    ? `SKU_INDUK=${values.sku_induk || values.barang_induk || operation.values.sku_induk || ''} | SKU_HASIL=${values.sku_hasil || operation.values.sku_hasil || ''} | JUMLAH=${values.jumlah_kemasan || operation.values.jumlah_kemasan || ''}`
    : `SKU_PAKET=${values.sku_paket || operation.values.sku_paket || ''} | JUMLAH=${values.jumlah_paket || operation.values.jumlah_paket || ''}`;
  return {
    rowNumber: operation.source.rowNumber,
    rawText: `[${operation.source.sheetName}] ${details}`,
    reason: operation.reason || operation.errors.map((error) => error.message).join('; ') || 'Operasi transfer tidak valid',
  };
};

const commitMultiSheetStockImport = async (preview, client, importedBy, operations) => {
  const data = preview.preview_data;
  if (!Array.isArray(data.validRows) || !Array.isArray(data.duplicateRows) ||
    !Array.isArray(data.rejectedRows)) {
    throw new InvariantError('Struktur baris Masuk Keluar pada preview tidak valid');
  }
  const { fileName, duplicateCount, validRows, rejectedRows } =
    validateStockImportPreviewData(data, { allowEmpty: true });
  const sourceLegacyTotal = validRows.length + duplicateCount + rejectedRows.length;
  const sourceTotal = sourceLegacyTotal + operations.length;

  const lockRows = [
    ...validRows,
    ...operations.filter((operation) => operation.status === 'valid')
      .flatMap((operation) => operation.movements),
  ];
  await stockRepository.lockStockImportMovements(lockRows, client);

  if (validRows.length > 0) {
    const products = await stockRepository.findProductsBySkus(
      [...new Set(validRows.map((row) => row.sku))], client);
    const productMap = new Map(products.map((product) => [product.sku, product]));
    validRows.forEach((row) => {
      const product = productMap.get(row.sku);
      if (!product) throw new NotFoundError(`Produk dengan SKU ${row.sku} tidak ditemukan`);
      if (!product.is_active) throw new InvariantError(`Produk ${row.sku} sudah nonaktif (discontinue)`);
    });
  }
  await revalidateTransferProducts(operations, client);
  const { uniqueRows, duplicateRows } = await splitDuplicateImportRows(validRows, client);
  await classifyTransferDuplicates(operations, client);
  await simulateTransferStock(operations, uniqueRows, rejectedRows, client);

  const acceptedTransfers = operations.filter((operation) => operation.status === 'valid');
  const transferDuplicates = operations.filter((operation) => operation.status === 'duplicate');
  const transferRejected = operations.filter((operation) =>
    operation.status === 'invalid' || operation.status === 'conflict');
  const movementRows = [
    ...uniqueRows,
    ...acceptedTransfers.flatMap((operation) => operation.movements.map((movement) => ({
      ...movement,
      rowNumber: operation.source.rowNumber,
      refSuffix: `${operation.operationType}-${operation.source.rowNumber}`,
    }))),
  ];
  const allRejected = [...rejectedRows, ...transferRejected.map(transferRejectedRow)];
  const totalDuplicate = duplicateCount + duplicateRows.length + transferDuplicates.length;
  const newRowCount = uniqueRows.length + acceptedTransfers.length;
  if (newRowCount + totalDuplicate + allRejected.length !== sourceTotal) {
    throw new InvariantError('Perhitungan baris sumber import stok tidak konsisten');
  }
  const { batch, insertedMovements } = await stockRepository.insertStockImportBatch({
    fileName,
    totalRows: sourceTotal,
    validRows: movementRows,
    newRowCount,
    duplicateCount: totalDuplicate,
    rejectedRows: allRejected,
    importedBy: importedBy || preview.requested_by_username,
  }, client);
  return {
    batch: {
      batchId: Number(batch.batch_id),
      jenisImpor: batch.jenis_impor,
      berkas: batch.nama_berkas,
      barisTotal: Number(batch.baris_total),
      barisBaru: Number(batch.baris_baru),
      barisDuplikat: Number(batch.baris_duplikat),
      barisDitolak: Number(batch.baris_ditolak),
      status: batch.status,
      diimporOleh: batch.diimpor_oleh,
      diimporPada: batch.diimpor_pada,
    },
    insertedCount: insertedMovements.length,
    insertedSourceRows: newRowCount,
    insertedTransferOperations: acceptedTransfers.length,
    skippedDuplicateCount: duplicateRows.length,
    transferDuplicateCount: transferDuplicates.length,
    rejectedLoggedCount: allRejected.length,
  };
};



/**
 * Menyimpan import stok berdasarkan preview yang sudah tersimpan
 * di PostgreSQL.
 *
 * Browser hanya mengirim previewId.
 * Seluruh data import diambil dari preview_data JSONB.
 */
const commitStockImport = async ({
  previewId,
  requestedByUserId,
  importedBy,
}) => {
  const userId = Number(requestedByUserId);

  if (!Number.isSafeInteger(userId) || userId <= 0) {
    throw new AuthenticationError(
      'Sesi pengguna tidak valid. Silakan login kembali.'
    );
  }

  return stockRepository.withStockImportPreviewTransaction(
    {
      previewId,
      requestedByUserId: userId,
    },
    async (preview, client) => {
      const operations = isRecord(preview.preview_data)
        ? validateTransferPreview(preview.preview_data) : null;
      if (operations && operations.length > 0) {
        return commitMultiSheetStockImport(preview, client, importedBy, operations);
      }
      // Tahap 1: Validasi data preview dari PostgreSQL.
      const {
        fileName,
        duplicateCount,
        validRows,
        rejectedRows,
      } = validateStockImportPreviewData(preview.preview_data);

      // Tahap 2: Periksa ulang keberadaan dan status produk.
      // Gunakan koneksi transaksi yang sama.
      if (validRows.length > 0) {
        const skus = [
          ...new Set(validRows.map((row) => row.sku)),
        ];

        const products = await stockRepository.findProductsBySkus(
          skus,
          client
        );

        const productMap = new Map(
          products.map((product) => [
            product.sku,
            product,
          ])
        );

        validRows.forEach((row) => {
          const product = productMap.get(row.sku);

          if (!product) {
            throw new NotFoundError(
              `Produk dengan SKU ${row.sku} tidak ditemukan`
            );
          }

          if (!product.is_active) {
            throw new InvariantError(
              `Produk ${row.sku} sudah nonaktif (discontinue)`
            );
          }
        });
      }

      // Tahap 3: Kunci kombinasi tanggal dan SKU.
      // Semua commit import yang menggunakan kombinasi sama
      // harus menunggu sampai transaksi sebelumnya selesai.
      await stockRepository.lockStockImportMovements(
        validRows,
        client
      );

      // Tahap 4: Periksa ulang duplikat setelah memperoleh lock.
      const {
        uniqueRows,
        duplicateRows,
      } = await splitDuplicateImportRows(validRows, client);

      const totalDuplicate =
        duplicateCount + duplicateRows.length;

      // Pertahankan perilaku commit sebelumnya.
      if (uniqueRows.length === 0 && validRows.length > 0) {
        throw new InvariantError(
          'Semua baris valid sudah tercatat sebelumnya, tidak ada data baru untuk disimpan'
        );
      }

      // Tahap 4: Hitung total baris yang akan dicatat.
      const totalRows =
        uniqueRows.length +
        totalDuplicate +
        rejectedRows.length;

      // Tahap 5: Simpan batch dan mutasi stok.
      // Fungsi ini tidak membuka transaksi baru.
      const {
        batch,
        insertedMovements,
      } = await stockRepository.insertStockImportBatch(
        {
          fileName,
          totalRows,
          validRows: uniqueRows,
          duplicateCount: totalDuplicate,
          rejectedRows,
          importedBy:
            importedBy || preview.requested_by_username,
        },
        client
      );

      // Tahap 6: Kembalikan format respons lama.
      // Penandaan consumed_at dilakukan oleh
      // withStockImportPreviewTransaction setelah callback ini berhasil.
      return {
        batch: {
          batchId: Number(batch.batch_id),
          jenisImpor: batch.jenis_impor,
          berkas: batch.nama_berkas,
          barisTotal: Number(batch.baris_total),
          barisBaru: Number(batch.baris_baru),
          barisDuplikat: Number(batch.baris_duplikat),
          barisDitolak: Number(batch.baris_ditolak),
          status: batch.status,
          diimporOleh: batch.diimpor_oleh,
          diimporPada: batch.diimpor_pada,
        },
        insertedCount: insertedMovements.length,
        skippedDuplicateCount: duplicateRows.length,
        rejectedLoggedCount: rejectedRows.length,
      };
    }
  );
};


module.exports = {
  getStocks,
  getStockSummary,
  getStockAlerts,
  getStockMovements,
  createBatchMovements,
  getOpnameSheet,
  getOpnameHistory,
  submitStockOpname,
  previewStockImport,
  commitStockImport,
};
