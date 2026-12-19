const crypto = require('crypto');
const stockRepository = require('../repositories/stockRepository');
const InvariantError = require('../exceptions/invariantError');
const NotFoundError = require('../exceptions/notFoundError');


const {
  round2,
  MAX_SUMBER_LENGTH,
  clipText,
} = require('./stockHelpers');



const {
  previewStockImport,
} = require('./stockImport/stockImportPreviewService');

const {
  commitStockImport,
} = require('./stockImport/stockImportCommitService');

const toNullableNumber = (value) => {
  if (value === null || value === undefined) {
    return null;
  }
  return Number(value);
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
    stokSistemOpname: toNullableNumber(row.stok_sistem_opname),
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
