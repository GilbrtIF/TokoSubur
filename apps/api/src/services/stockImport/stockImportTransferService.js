const stockRepository = require('../../repositories/stockRepository');

const {
  round2,
  MAX_SUMBER_LENGTH,
  isValidIsoDate,
} = require('../stockHelpers');

const {
  transferFingerprint,
  storedTransferFingerprint,
} = require('./stockImportDeduplicationService');

const TRANSFER_SHEET_ORDER = {
  'Masuk Keluar': 0,
  Pemecahan: 1,
  'Rakit Paket': 2,
};

const transferIssue = (field, message) => ({
  field,
  code: 'EXPRESS_VALIDATION',
  message,
});

const positiveQuantity = (value) =>
  value !== null &&
  value !== '' &&
  Number.isFinite(Number(value)) &&
  Number(value) > 0;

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
  left.size === right.size &&
  [...left].every(([key, count]) => right.get(key) === count);

const overlapsCounts = (left, right) =>
  [...left].some(([key]) => right.has(key));

const transferNote = (operationType, movement, value) => {
  if (value.catatan) return value.catatan;

  if (operationType === 'SPLIT') {
    return movement.jenis === 'SPLIT_OUT'
      ? `Pemecahan ke ${value.sku_hasil}`
      : `Pemecahan dari ${value.sku_induk}`;
  }

  return movement.jenis === 'ASSEMBLE_OUT'
    ? `Perakitan paket ${value.sku_paket}`
    : `Hasil perakitan paket ${value.sku_paket}`;
};

const transferOperation = (row, operationType) => ({
  source: {
    sheetName: row.sheet,
    rowNumber: row.rowNumber,
  },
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

const rejectTransferOperation = (
  operation,
  field,
  message,
  status = 'invalid'
) => {
  const target = operation;

  target.status = status;
  target.reason = message;
  target.errors.push(transferIssue(field, message));
};

const validateTransferOperation = (
  operation,
  products,
  componentsByBundle
) => {
  if (operation.status !== 'valid') return;

  const value = operation.values;
  const { tanggal } = value;

  if (!isValidIsoDate(tanggal)) {
    rejectTransferOperation(
      operation,
      'tanggal',
      'Tanggal operasi tidak valid'
    );
    return;
  }

  if (
    operation.movements.some((movement) =>
      String(movement.catatan || '').length > MAX_SUMBER_LENGTH
    )
  ) {
    rejectTransferOperation(
      operation,
      'catatan',
      'Catatan mutasi maksimal 200 karakter'
    );
    return;
  }

  const getProduct = (sku, field) => {
    const product = products.get(String(sku || '').toUpperCase());

    if (!product) {
      throw new Error(`${field} tidak ditemukan di katalog`);
    }

    if (!product.is_active) {
      throw new Error(`${field} sudah nonaktif`);
    }

    return product;
  };

  try {
    let expected;

    if (operation.operationType === 'SPLIT') {
      const parent = getProduct(value.sku_induk, 'Barang induk');
      const result = getProduct(value.sku_hasil, 'SKU hasil');

      if (!parent.is_induk_pemecahan) {
        throw new Error('Produk induk bukan barang induk pemecahan');
      }

      if (result.sku_induk !== parent.sku) {
        throw new Error('Relasi SKU hasil dan barang induk tidak sesuai');
      }

      if (!positiveQuantity(result.faktor_ke_induk)) {
        throw new Error('Faktor konversi SKU hasil tidak valid');
      }

      if (!positiveQuantity(value.jumlah_kemasan)) {
        throw new Error('Jumlah kemasan tidak valid');
      }

      const qtyInduk = round2(
        Number(value.jumlah_kemasan) * Number(result.faktor_ke_induk)
      );

      const qtyHasil = round2(value.jumlah_kemasan);

      if (
        !Number.isFinite(qtyInduk) ||
        !Number.isFinite(qtyHasil) ||
        qtyInduk <= 0 ||
        qtyHasil <= 0
      ) {
        throw new Error('Hasil konversi mutasi tidak valid');
      }

      expected = [
        {
          tanggal,
          sku: parent.sku,
          jenis: 'SPLIT_OUT',
          qty: -qtyInduk,
        },
        {
          tanggal,
          sku: result.sku,
          jenis: 'SPLIT_IN',
          qty: qtyHasil,
        },
      ];
    } else {
      const bundle = getProduct(value.sku_paket, 'SKU paket');

      if (!bundle.is_bundle) {
        throw new Error('Produk bukan bundle');
      }

      if (!positiveQuantity(value.jumlah_paket)) {
        throw new Error('Jumlah paket tidak valid');
      }

      const components = componentsByBundle.get(bundle.sku) || [];

      if (components.length === 0) {
        throw new Error('Komponen bundle belum dikonfigurasi');
      }

      expected = components.map((component) => {
        const product = getProduct(
          component.sku_komponen,
          'Komponen paket'
        );

        if (
          !component.komponen_aktif ||
          !positiveQuantity(component.qty_komponen_per_paket)
        ) {
          throw new Error(
            'Komponen paket atau rasio kebutuhan tidak valid'
          );
        }

        const qty = round2(
          Number(value.jumlah_paket) *
            Number(component.qty_komponen_per_paket)
        );

        if (!Number.isFinite(qty) || qty <= 0) {
          throw new Error('Hasil perhitungan komponen tidak valid');
        }

        return {
          tanggal,
          sku: product.sku,
          jenis: 'ASSEMBLE_OUT',
          qty: -qty,
        };
      });

      const bundleQty = round2(value.jumlah_paket);

      if (!Number.isFinite(bundleQty) || bundleQty <= 0) {
        throw new Error('Hasil perhitungan paket tidak valid');
      }

      expected.push({
        tanggal,
        sku: bundle.sku,
        jenis: 'ASSEMBLE_IN',
        qty: bundleQty,
      });
    }

    const actualCounts = movementCounts(
      operation.movements,
      transferPlanKey
    );

    const expectedCounts = movementCounts(
      expected,
      transferPlanKey
    );

    if (!sameCounts(actualCounts, expectedCounts)) {
      throw new Error(
        'Rencana mutasi FastAPI tidak sesuai dengan konfigurasi produk Express'
      );
    }
  } catch (error) {
    rejectTransferOperation(
      operation,
      'movements',
      error.message
    );
  }
};

const classifyTransferDuplicates = async (operations, executor) => {
  const candidates = operations.filter(
    (operation) => operation.status === 'valid'
  );

  if (candidates.length === 0) return;

  const dates = candidates
    .map((operation) => operation.values.tanggal)
    .sort();

  const skus = [
    ...new Set(
      candidates.flatMap((operation) =>
        operation.movements.map((movement) => movement.sku)
      )
    ),
  ];

  const matchingRows =
    await stockRepository.findExistingStockMovementsForDedup(
      {
        minDate: dates[0],
        maxDate: dates[dates.length - 1],
        skus,
      },
      executor
    );

  const refs = [
    ...new Set(
      matchingRows
        .map((row) => String(row.ref || ''))
        .filter(Boolean)
    ),
  ];

  const completeRows =
    refs.length > 0
      ? await stockRepository.findStockMovementsByRefs(refs, executor)
      : [];

  const groups = new Map();

  completeRows.forEach((row) => {
    if (!groups.has(row.ref)) {
      groups.set(row.ref, []);
    }

    groups.get(row.ref).push(row);
  });

  const ungrouped = matchingRows.filter(
    (row) => !row.ref || !groups.has(row.ref)
  );

  const consumed = new Set();

  candidates.forEach((operation) => {
    const fingerprints = movementCounts(
      operation.movements,
      transferFingerprint
    );

    const exactRef = [...groups].find(
      ([ref, rows]) =>
        !consumed.has(ref) &&
        sameCounts(
          fingerprints,
          movementCounts(rows, storedTransferFingerprint)
        )
    );

    if (exactRef) {
      consumed.add(exactRef[0]);

      const target = operation;
      target.status = 'duplicate';
      target.reason =
        `Operasi identik sudah tercatat dengan referensi ${exactRef[0]}`;

      return;
    }

    const partial =
      [...groups].some(
        ([ref, rows]) =>
          !consumed.has(ref) &&
          overlapsCounts(
            fingerprints,
            movementCounts(rows, storedTransferFingerprint)
          )
      ) ||
      ungrouped.some((row) =>
        fingerprints.has(storedTransferFingerprint(row))
      );

    if (partial) {
      rejectTransferOperation(
        operation,
        'movements',
        'Sebagian mutasi cocok dengan transaksi tersimpan; operasi perlu diperiksa',
        'conflict'
      );
    }
  });
};

const simulateTransferStock = async (
  operations,
  validRows,
  rejectedRows,
  executor
) => {
  const events = [
    ...validRows.map((row) => ({
      tanggal: row.tanggal,
      sheetName: 'Masuk Keluar',
      rowNumber: row.rowNumber,
      movements: [{ sku: row.sku, qty: row.qty }],
      row,
    })),

    ...operations
      .filter((operation) => operation.status === 'valid')
      .map((operation) => ({
        tanggal: operation.values.tanggal,
        sheetName: operation.source.sheetName,
        rowNumber: operation.source.rowNumber,
        movements: operation.movements,
        operation,
      })),
  ];

  if (events.length === 0) return;

  const skus = [
    ...new Set(
      events.flatMap((event) =>
        event.movements.map((movement) => movement.sku)
      )
    ),
  ];

  const stocks = await stockRepository.findCurrentStocksBySkus(
    skus,
    executor
  );

  const balance = new Map(
    stocks.map((stock) => [stock.sku, Number(stock.stok)])
  );

  events.sort(
    (left, right) =>
      left.tanggal.localeCompare(right.tanggal) ||
      TRANSFER_SHEET_ORDER[left.sheetName] -
        TRANSFER_SHEET_ORDER[right.sheetName] ||
      left.rowNumber - right.rowNumber
  );

  const rejectEvent = (event, message) => {
    if (event.operation) {
      rejectTransferOperation(event.operation, 'stock', message);
      return;
    }

    const index = validRows.indexOf(event.row);
    validRows.splice(index, 1);

    rejectedRows.push({
      rowNumber: event.rowNumber,
      rawText: [
        event.row.tanggal,
        event.row.sku,
        event.row.jenis,
        event.row.qty,
        event.row.catatan,
      ]
        .filter((value) => value !== null)
        .join(' | '),
      reason: message,
    });
  };

  events.forEach((event) => {
    const outgoing = new Map();

    event.movements
      .filter((movement) => movement.qty < 0)
      .forEach((movement) => {
        outgoing.set(
          movement.sku,
          (outgoing.get(movement.sku) || 0) - movement.qty
        );
      });

    const shortage = [...outgoing].find(
      ([sku, needed]) =>
        !Number.isFinite(
          balance.get(sku) === undefined ? 0 : balance.get(sku)
        ) ||
        (balance.get(sku) || 0) < 0 ||
        (balance.get(sku) || 0) < needed
    );

    if (shortage) {
      rejectEvent(
        event,
        `Stok ${shortage[0]} tidak mencukupi: dibutuhkan ${shortage[1]}, tersedia ${balance.get(shortage[0]) || 0}`
      );

      return;
    }

    const negativeStartingStock = event.movements.some(
      (movement) =>
        !Number.isFinite(
          balance.get(movement.sku) === undefined
            ? 0
            : balance.get(movement.sku)
        ) ||
        (balance.get(movement.sku) || 0) < 0
    );

    if (negativeStartingStock) {
      rejectEvent(
        event,
        'Saldo stok awal tidak valid untuk operasi'
      );

      return;
    }

    const nextBalances = new Map();

    event.movements.forEach((movement) => {
      const previous = nextBalances.has(movement.sku)
        ? nextBalances.get(movement.sku)
        : balance.get(movement.sku) || 0;

      nextBalances.set(
        movement.sku,
        round2(previous + movement.qty)
      );
    });

    if (
      [...nextBalances.values()].some(
        (value) => !Number.isFinite(value) || value < 0
      )
    ) {
      rejectEvent(
        event,
        'Saldo hasil simulasi tidak valid'
      );

      return;
    }

    nextBalances.forEach((value, sku) =>
      balance.set(sku, value)
    );
  });
};

const revalidateTransferProducts = async (operations, executor) => {
  const valid = operations.filter(
    (operation) => operation.status === 'valid'
  );

  if (valid.length > 0) {
    const referencedSkus = [
      ...new Set(
        valid
          .flatMap((operation) =>
            operation.operationType === 'SPLIT'
              ? [
                  operation.values.sku_induk,
                  operation.values.sku_hasil,
                ]
              : [operation.values.sku_paket]
          )
          .filter(Boolean)
      ),
    ];

    const bundleSkus = [
      ...new Set(
        valid
          .filter(
            (operation) => operation.operationType === 'ASSEMBLE'
          )
          .map((operation) => operation.values.sku_paket)
          .filter(Boolean)
      ),
    ];

    const [initialProducts, components] = await Promise.all([
      stockRepository.findProductsBySkus(referencedSkus, executor),

      bundleSkus.length > 0
        ? stockRepository.findBundleComponentsBySkus(
            bundleSkus,
            executor
          )
        : [],
    ]);

    const products = new Map(
      initialProducts.map((product) => [
        product.sku.toUpperCase(),
        product,
      ])
    );

    const componentSkus = [
      ...new Set(
        components.map((component) => component.sku_komponen)
      ),
    ].filter((sku) => !products.has(sku.toUpperCase()));

    if (componentSkus.length > 0) {
      const extraProducts =
        await stockRepository.findProductsBySkus(
          componentSkus,
          executor
        );

      extraProducts.forEach((product) =>
        products.set(product.sku.toUpperCase(), product)
      );
    }

    const componentsByBundle = new Map();

    components.forEach((component) => {
      if (!componentsByBundle.has(component.sku_paket)) {
        componentsByBundle.set(component.sku_paket, []);
      }

      componentsByBundle
        .get(component.sku_paket)
        .push(component);
    });

    valid.forEach((operation) =>
      validateTransferOperation(
        operation,
        products,
        componentsByBundle
      )
    );
  }
};

const processTransferOperations = async (
  processed,
  validRows,
  rejectedRows
) => {
  const splitRows = processed.splitRows || [];
  const assemblyRows = processed.assemblyRows || [];

  const operations = [
    ...splitRows.map((row) => transferOperation(row, 'SPLIT')),
    ...assemblyRows.map((row) => transferOperation(row, 'ASSEMBLE')),
  ];

  await revalidateTransferProducts(operations);
  await classifyTransferDuplicates(operations);

  if (operations.length > 0) {
    await simulateTransferStock(
      operations,
      validRows,
      rejectedRows
    );
  }

  const accepted = operations.filter(
    (operation) => operation.status === 'valid'
  );

  return {
    splitRows: operations.filter(
      (operation) => operation.operationType === 'SPLIT'
    ),

    assemblyRows: operations.filter(
      (operation) => operation.operationType === 'ASSEMBLE'
    ),

    summary: {
      totalOperations: operations.length,

      validOperations: accepted.length,

      invalidOperations: operations.filter(
        (operation) => operation.status === 'invalid'
      ).length,

      duplicateOperations: operations.filter(
        (operation) => operation.status === 'duplicate'
      ).length,

      conflictOperations: operations.filter(
        (operation) => operation.status === 'conflict'
      ).length,

      movementCount: accepted.reduce(
        (count, operation) =>
          count + operation.movements.length,
        0
      ),

      incomingMovements: accepted.reduce(
        (count, operation) =>
          count +
          operation.movements.filter(
            (movement) => movement.qty > 0
          ).length,
        0
      ),

      outgoingMovements: accepted.reduce(
        (count, operation) =>
          count +
          operation.movements.filter(
            (movement) => movement.qty < 0
          ).length,
        0
      ),
    },
  };
};

const summarizeTransferSheet = (rows) => ({
  totalRows: rows.length,

  valid: rows.filter(
    (row) => row.status === 'valid'
  ).length,

  invalid: rows.filter(
    (row) =>
      row.status === 'invalid' || row.status === 'conflict'
  ).length,

  duplicate: rows.filter(
    (row) => row.status === 'duplicate'
  ).length,

  rowsWithWarnings: rows.filter(
    (row) => row.warnings.length > 0
  ).length,

  movements: rows
    .filter((row) => row.status === 'valid')
    .reduce(
      (count, row) => count + row.movements.length,
      0
    ),
});

module.exports = {
  processTransferOperations,
  summarizeTransferSheet,
  revalidateTransferProducts,
  classifyTransferDuplicates,
  simulateTransferStock,
};