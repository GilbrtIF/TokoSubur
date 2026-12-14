
const path = require('path');
const XLSX = require('xlsx');
const { InvariantError } = require('../exceptions');
const { formatExcelDate } = require('./tabularFileParser');

const STOCK_SHEETS = {
  'Masuk Keluar': ['Tanggal', 'SKU', 'Jenis', 'Qty', 'Harga Beli Satuan', 'Supplier', 'Keterangan'],
  Pemecahan: ['Tanggal', 'Barang Induk', 'Bahan Dipakai (kg)', 'SKU Hasil', 'Jumlah Kemasan', 'Catatan'],
  'Rakit Paket': ['Tanggal', 'SKU Paket', 'Jumlah Paket Jadi', 'Catatan'],
};

const OFFLINE_HEADERS = [
  'Tanggal',
  'No. Nota',
  'Nama Produk di Nota',
  'Qty',
  'Harga Satuan',
  'Diskon',
  'Subtotal',
  'Catatan',
];

const ONLINE_HEADERS = [
  'NO',
  'TANGGAL PESANAN MASUK',
  'NO ORDER',
  'DAERAH',
  'NO HP',
  'SKU BARANG',
  'NAMA PRODUK',
  'HARGA',
  'QTY',
  'BRUTO',
  'DISKON',
  'RP DISKON PLATFORM',
  'RP DISKON',
  'NETTO',
  'TOTAL',
  'ONGKIR',
  'PROMO ONGKIR',
  'BIAYA PROGRAM ONGKIR',
  'SISA ONGKIR (TANGGUNGAN PEMBELI)',
  'KOMISI PLATFORM',
  'KOMISI AFFILIATOR / BIAYA CASHBACK',
  'LABA KOTOR (TIKTOK)',
  'HARGA KULAKAN',
  'BIAYA PACKING',
  'LABA BERSIH',
  'BIAYA BALIK KULAKAN',
  'LABA BERSIH TOTAL',
];

const present = (value) =>
  value === null || value === undefined ? '' : value;

/**
 * Mengubah harga dalam format Indonesia menjadi angka.
 *
 * Contoh:
 * 19000          -> 19000
 * "19.100"       -> 19100
 * "Rp 19.100"    -> 19100
 * "19.100,50"    -> 19100.50
 * "Rp 19.100,50" -> 19100.50
 *
 * Nilai yang tidak dikenali menghasilkan NaN.
 */
const parsePurchasePrice = (value) => {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : Number.NaN;
  }

  const text = String(present(value))
    .trim()
    .replace(/^rp\.?\s*/i, '')
    .replace(/\s+/g, '');

  if (!text) {
    return Number.NaN;
  }

  // Angka bulat tanpa pemisah.
  if (/^\d+$/.test(text)) {
    return Number(text);
  }

  // Format Indonesia: 19.100 atau 19.100,50.
  if (/^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(text)) {
    return Number(text.replace(/\./g, '').replace(',', '.'));
  }

  // Format desimal dengan koma: 19100,50.
  if (/^\d+,\d{1,2}$/.test(text)) {
    return Number(text.replace(',', '.'));
  }

  // Format desimal dengan titik: 19100.50.
  if (/^\d+\.\d{1,2}$/.test(text)) {
    return Number(text);
  }

  return Number.NaN;
};

const readWorkbook = (file) => {
  if (
    !file ||
    !file.buffer ||
    !['.xlsx', '.xls'].includes(
      path.extname(file.originalname || '').toLowerCase()
    )
  ) {
    throw new InvariantError(
      'Gunakan berkas Excel sesuai template (.xlsx atau .xls).'
    );
  }

  try {
    return XLSX.read(file.buffer, {
      type: 'buffer',
      cellDates: false,
    });
  } catch (error) {
    throw new InvariantError(
      `Berkas Excel tidak dapat dibaca: ${error.message}`
    );
  }
};

const readSheet = (workbook, name, headers) => {
  const sheet = workbook.Sheets[name];

  if (!sheet) {
    throw new InvariantError(`Sheet "${name}" tidak ditemukan.`);
  }

  const allRows = XLSX.utils.sheet_to_json(sheet, {
    header: 1,
    defval: '',
    blankrows: true,
  });

  const actual = (allRows[0] || []).map((cell) =>
    String(present(cell)).trim()
  );

  if (
    actual.length !== headers.length ||
    actual.some((cell, index) => cell !== headers[index])
  ) {
    throw new InvariantError(
      `Header sheet "${name}" harus persis mengikuti template, termasuk urutannya: ${headers.join(', ')}.`
    );
  }

  return allRows
    .slice(1)
    .map((cells, index) => ({
      rowNumber: index + 2,
      cells: headers.map((_, column) => present(cells[column])),
    }))
    .filter(({ cells }) =>
      cells.some((value) => String(value).trim() !== '')
    );
};

const parseStockTemplate = (file) => {
  const workbook = readWorkbook(file);

  // Membaca dan mempertahankan ketiga sheet stok.
  const sheets = Object.fromEntries(
    Object.entries(STOCK_SHEETS).map(([name, headers]) => [
      name,
      readSheet(workbook, name, headers).map((row) => ({
        ...row,
        sheetName: name,
      })),
    ])
  );

  const rowErrors = new Map();

  // Validasi jenis mutasi, harga beli, dan supplier.
  sheets['Masuk Keluar'].forEach(({ rowNumber, cells }) => {
    const type = String(cells[2]).trim().toUpperCase();
    const errors = [];

    if (
      !['RESTOK', 'RETUR PEMBELI', 'RUSAK/KADALUARSA'].includes(type)
    ) {
      errors.push(
        'Jenis harus RESTOK, RETUR PEMBELI, atau RUSAK/KADALUARSA'
      );
    }

    if (type === 'RESTOK') {
      const purchasePrice = parsePurchasePrice(cells[4]);

      if (
        !Number.isFinite(purchasePrice) ||
        purchasePrice <= 0
      ) {
        errors.push(
          'Harga Beli Satuan wajib berupa angka positif untuk RESTOK'
        );
      }

      if (!String(cells[5]).trim()) {
        errors.push('Supplier wajib diisi untuk RESTOK');
      }
    }

    if (errors.length) {
      rowErrors.set(rowNumber, errors);
    }
  });

  const sourceRows = sheets['Masuk Keluar'];

  const rowsByNumber = new Map(
    sourceRows.map((row) => [row.rowNumber, row])
  );

  // Membuat workbook khusus untuk dikirim ke FastAPI.
  // Harga dan supplier tetap berada di metadata template Express.
  const normalized = [
    ['tanggal', 'sku', 'jenis', 'qty', 'keterangan'],
  ];

  const lastRow = sourceRows.length
    ? sourceRows[sourceRows.length - 1].rowNumber
    : 1;

  // Mempertahankan nomor baris Excel termasuk baris kosong.
  Array.from(
    { length: Math.max(0, lastRow - 1) },
    (_, index) => index + 2
  ).forEach((rowNumber) => {
    const row = rowsByNumber.get(rowNumber);

    if (!row) {
      normalized.push(['', '', '', '', '']);
      return;
    }

    const [tanggal, sku, jenis, qty, , , keterangan] = row.cells;
    const qtyText = String(qty).trim();

    normalized.push([
      formatExcelDate(tanggal),
      sku,
      jenis,
      /^\d+(?:[.,]\d+)?\s+karung$/i.test(qtyText)
        ? Number(qtyText.split(/\s+/)[0].replace(',', '.'))
        : qty,
      keterangan,
    ]);
  });

  const converted = XLSX.utils.book_new();

  XLSX.utils.book_append_sheet(
    converted,
    XLSX.utils.aoa_to_sheet(normalized),
    'Masuk Keluar'
  );

  // Normalisasi tanggal pada sheet Pemecahan dan Rakit Paket.
  // Nama transferSourceRows digunakan agar tidak men-shadow
  // variabel sourceRows pada scope parseStockTemplate.
  ['Pemecahan', 'Rakit Paket'].forEach((name) => {
    const transferSourceRows = XLSX.utils.sheet_to_json(
      workbook.Sheets[name],
      {
        header: 1,
        defval: '',
        blankrows: true,
      }
    );

    const normalizedRows = transferSourceRows.map((cells, index) => {
      const row = [...cells];

      // Baris pertama merupakan header, bukan tanggal data.
      if (index > 0) {
        row[0] = formatExcelDate(row[0]);
      }

      return row;
    });

    XLSX.utils.book_append_sheet(
      converted,
      XLSX.utils.aoa_to_sheet(normalizedRows),
      name
    );
  });

  return {
    rows: sourceRows,
    sheets,
    rowErrors,
    processingFile: {
      ...file,
      buffer: XLSX.write(converted, {
        type: 'buffer',
        bookType: 'xlsx',
      }),
      originalname: 'stok-normalized.xlsx',
    },
  };
};

const parseSalesTemplate = (file) => {
  const workbook = readWorkbook(file);
  const first = workbook.SheetNames[0];

  const online = first === 'Penjualan Online';
  const offline = first === 'Penjualan Offline';

  if (!online && !offline) {
    throw new InvariantError(
      'Sheet pertama harus "Penjualan Offline" atau "Penjualan Online" sesuai template.'
    );
  }

  const headers = online ? ONLINE_HEADERS : OFFLINE_HEADERS;

  return {
    type: online ? 'online' : 'offline',
    rows: readSheet(workbook, first, headers),
  };
};

const numeric = (value) =>
  value === '' || value === null || value === undefined
    ? null
    : Number(value);

const hasText = (value) =>
  String(present(value)).trim() !== '';

const sameMoney = (a, b) =>
  Math.abs(a - b) < 0.01;

const normalizeSalesTemplateRows = (
  { type, rows },
  { kanal, month }
) =>
  rows.map(({ rowNumber, cells }) => {
    const online = type === 'online';

    const date = formatExcelDate(cells[online ? 1 : 0]);
    const order = cells[online ? 2 : 1];
    const identifier = cells[online ? 5 : 2];
    const qty = cells[online ? 8 : 3];
    const price = cells[online ? 7 : 4];

    let discount = online ? cells[12] : cells[5];

    const total = online ? cells[9] : cells[6];
    const errors = [];

    if (online && typeof order === 'number' && !Number.isSafeInteger(order)) {
      errors.push(
        'NO ORDER terlalu panjang sebagai angka Excel; ubah sel menjadi teks agar nomor tidak berubah'
      );
    }

    if (online && !hasText(discount) && hasText(cells[10])) {
      const percentText = String(cells[10]).trim();

      const percent = percentText.endsWith('%')
        ? Number(percentText.slice(0, -1)) / 100
        : Number(percentText);

      if (
        !Number.isFinite(percent) ||
        percent < 0 ||
        percent > 1
      ) {
        errors.push(
          'DISKON harus persentase antara 0 dan 100%'
        );
      } else if (Number.isFinite(Number(total))) {
        discount = Math.round(
          Number(total) * percent * 100
        ) / 100;
      }
    }

    [
      ['Tanggal', date],
      ['Nomor pesanan/nota', order],
      ['Produk/SKU', identifier],
      ['Qty', qty],
      ['Harga', price],
      [online ? 'BRUTO' : 'Subtotal', total],
    ].forEach(([label, value]) => {
      if (!hasText(value)) {
        errors.push(`${label} wajib diisi`);
      }
    });

    if (online && !hasText(cells[6])) {
      errors.push('NAMA PRODUK wajib diisi');
    }

    if (
      month &&
      type === 'offline' &&
      date.slice(0, 7) !== month
    ) {
      errors.push(
        `Tanggal harus berada di bulan laporan ${month}`
      );
    }

    const qtyNumber = numeric(qty);
    const priceNumber = numeric(price);

    const discountNumber =
      numeric(discount) === null
        ? 0
        : numeric(discount);

    const totalNumber = numeric(total);

    if (
      totalNumber !== null &&
      (!Number.isFinite(totalNumber) || totalNumber < 0)
    ) {
      errors.push(
        `${online ? 'BRUTO' : 'Subtotal'} harus angka minimal 0`
      );
    }

    if (online) {
      [
        11, 12, 13, 15, 16, 17, 18,
        19, 20, 21, 22, 23, 24,
      ].forEach((index) => {
        if (
          hasText(cells[index]) &&
          (
            !Number.isFinite(Number(cells[index])) ||
            Number(cells[index]) < 0
          )
        ) {
          errors.push(
            `${ONLINE_HEADERS[index]} harus angka minimal 0`
          );
        }
      });

      if (
        hasText(cells[13]) &&
        Number.isFinite(totalNumber) &&
        Number.isFinite(discountNumber) &&
        !sameMoney(
          Number(cells[13]),
          totalNumber - discountNumber
        )
      ) {
        errors.push(
          'NETTO tidak sesuai BRUTO − RP DISKON'
        );
      }
    }

    if (
      qtyNumber !== null &&
      priceNumber !== null &&
      Number.isFinite(qtyNumber) &&
      Number.isFinite(priceNumber)
    ) {
      const calculated = qtyNumber * priceNumber;

      if (
        totalNumber !== null &&
        Number.isFinite(totalNumber) &&
        !sameMoney(
          totalNumber,
          online
            ? calculated
            : calculated - discountNumber
        )
      ) {
        errors.push(
          online
            ? 'BRUTO tidak sesuai HARGA × QTY'
            : 'Subtotal tidak sesuai Qty × Harga Satuan − Diskon'
        );
      }
    }

    return {
      rowNumber,
      tanggal: date,
      kanal,
      noPesanan: String(present(order)).trim(),
      identifier: String(present(identifier)).trim(),
      qty,
      hargaSatuan: price,
      diskonRp: discount,
      templateErrors: errors,
      rawText: [date, order, identifier, qty, price].join(' | '),
    };
  });

module.exports = {
  parseStockTemplate,
  parseSalesTemplate,
  normalizeSalesTemplateRows,
  parsePurchasePrice,
};
