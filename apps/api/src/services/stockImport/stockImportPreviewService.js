const crypto = require('crypto');

const stockRepository = require('../../repositories/stockRepository');
const productRepository = require('../../repositories/productRepository');
const dataProcessingClient = require('../../integrations/dataProcessingClient');

const InvariantError = require('../../exceptions/invariantError');
const AuthenticationError = require('../../exceptions/authenticationError');
const { ServiceUnavailableError } = require('../../exceptions');

const {
  parseStockTemplate,
  parsePurchasePrice,
} = require('../../utils/importTemplateParser');

const { isValidIsoDate } = require('../stockHelpers');

const {
  splitDuplicateImportRows,
} = require('./stockImportDeduplicationService');

const {
  processTransferOperations,
  summarizeTransferSheet,
} = require('./stockImportTransferService');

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

module.exports = {
  previewStockImport,
};