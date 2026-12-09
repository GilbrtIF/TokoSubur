const db = require('../config/db');

const findReferences = async (identifiers) => {
  const normalized = [...new Set(identifiers.map((value) => value.trim().toLowerCase()))];
  if (!normalized.length) return { products: [], mappings: [], channels: [], priceHistory: [] };
  const [products, mappings, channels] = await Promise.all([
    db.query('SELECT sku, nama, harga_jual_online FROM products WHERE LOWER(sku) = ANY($1::text[]) OR LOWER(TRIM(nama)) = ANY($1::text[]) OR sku IN (SELECT sku_hasil FROM product_mapping WHERE status = \'masuk\' AND LOWER(TRIM(teks)) = ANY($1::text[]))', [normalized]),
    db.query("SELECT LOWER(TRIM(teks)) AS identifier, sku_hasil AS sku FROM product_mapping WHERE status = 'masuk' AND sku_hasil IS NOT NULL AND LOWER(TRIM(teks)) = ANY($1::text[])", [normalized]),
    db.query("SELECT kanal FROM channels WHERE LOWER(jenis) IN ('marketplace', 'online')"),
  ]);
  const skus = products.rows.map((row) => row.sku);
  const history = skus.length ? await db.query("SELECT sku, to_char(bulan, 'YYYY-MM') AS periode, harga FROM product_price_history WHERE jenis_harga = 'jual_online' AND sku = ANY($1::varchar[])", [skus]) : { rows: [] };
  return { products: products.rows, mappings: mappings.rows, channels: channels.rows, priceHistory: history.rows };
};

const findExistingKeys = async (periods) => {
  if (!periods.length) return [];
  const { rows } = await db.query('SELECT periode, kanal, sku FROM marketplace_metrics WHERE periode = ANY($1::varchar[])', [periods]);
  return rows;
};

const findSourceRows = async (names) => {
  const { rows } = await db.query(`SELECT berkas, baris_excel, periode, periode_mulai, periode_akhir,
    kanal, sku, impresi, klik, pesanan, rating, jumlah_ulasan, harga_tayang
    FROM marketplace_metrics WHERE berkas = ANY($1::varchar[])`, [names]);
  return rows;
};

const insertRows = async (rows, filename) => {
  if (!rows.length) return 0;
  const client = await db.connect();
  let inserted = 0;
  try {
    await client.query('BEGIN');
    for (let offset = 0; offset < rows.length; offset += 100) {
      const batch = rows.slice(offset, offset + 100);
      const values = [];
      const placeholders = batch.map((row) => {
        const start = values.length;
        values.push(row.periode, row.periodeMulai, row.periodeAkhir, row.kanal, row.sku,
          row.impresi, row.klik, row.pesanan, row.rating, row.jumlahUlasan, row.hargaTayang,
          row.aturanSku, row.skuInferred, row.sheet ? `${filename}[${row.sheet}]`.slice(0, 200) : filename, row.rowNumber);
        return `(${Array.from({ length: 15 }, (_, index) => `$${start + index + 1}`).join(', ')})`;
      });
      // Query tiap batch berjalan berurutan dalam transaksi yang sama.
      // eslint-disable-next-line no-await-in-loop
      const result = await client.query(`
        INSERT INTO marketplace_metrics
          (periode, periode_mulai, periode_akhir, kanal, sku, impresi, klik, pesanan,
           rating, jumlah_ulasan, harga_tayang, aturan_sku, sku_inferred, berkas, baris_excel)
        VALUES ${placeholders.join(', ')}
        ON CONFLICT (periode, kanal, sku) DO NOTHING
      `, values);
      inserted += result.rowCount;
    }
    await client.query('COMMIT');
    return inserted;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

const getAnalytics = async ({ from, to }) => {
  const periods = [from.slice(0, 7), to.slice(0, 7)];
  const [channels, products] = await Promise.all([
    db.query(`SELECT kanal, SUM(impresi)::bigint AS impresi, SUM(klik)::bigint AS klik,
      SUM(pesanan)::bigint AS pesanan FROM marketplace_metrics
      WHERE periode BETWEEN $1 AND $2 GROUP BY kanal ORDER BY kanal`, periods),
    db.query(`SELECT mm.sku, p.nama, SUM(mm.klik)::bigint AS klik,
      SUM(mm.pesanan)::bigint AS pesanan FROM marketplace_metrics mm
      JOIN products p ON p.sku = mm.sku WHERE mm.periode BETWEEN $1 AND $2
      GROUP BY mm.sku, p.nama HAVING SUM(mm.klik) > 0 ORDER BY klik DESC, mm.sku`, periods),
  ]);
  return { channels: channels.rows, products: products.rows };
};

module.exports = { findReferences, findExistingKeys, findSourceRows, insertRows, getAnalytics };
