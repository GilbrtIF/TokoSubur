# Laporan Rancangan Data Terkini — TokoSubur

**Tanggal pemeriksaan:** 7 Desember 2026 (Asia/Jakarta)

**Status:** Dokumentasi kondisi terpasang, bukan usulan migrasi

**Sumber pembanding:** ERD v4, `schema_postgres (2).sql`, `KAMUS_DATA (1).md`, migrasi `apps/api/migrations/`, dan katalog PostgreSQL yang terhubung ke `apps/api` (database bernama `postgres`).

## 1. Ringkasan eksekutif

Skema terpasang memiliki **25 tabel dasar, 256 kolom tabel dasar, 11 view, 35 foreign key, dan 49 indeks**. Dua puluh tabel domain pada ERD v4 tetap ada. Empat tabel aplikasi ditambahkan untuk akun pengguna, alur Data Processing, audit review, dan pratinjau impor stok. Satu tabel `pgmigrations` dikelola alat migrasi dan bukan entitas bisnis. Ketiga view awal dan delapan view yang diusulkan ERD v4 sudah terpasang.

Seluruh **195 kolom** yang didefinisikan dalam SQL awal dan kamus data masih ada pada 20 tabel asal. Dua kolom ditambahkan ke tabel asal, dua panjang `VARCHAR` diperbesar, dan enam ID `INT` diberi sequence otomatis. Nama tabel domain tetap sama. Tidak ditemukan PostgreSQL enum type maupun trigger buatan aplikasi pada pemeriksaan katalog.

Laporan ini memotret skema **database yang dikonfigurasi pada lingkungan pemeriksaan**. Isinya tidak membuktikan bahwa semua lingkungan deployment memiliki migrasi yang sama. Tidak ada DDL, DML, atau perubahan skema yang dijalankan untuk menyusun laporan.

## 2. Klasifikasi entitas

| Kelompok | Tabel | Kunci utama | Fungsi |
|---|---|---|---|
| Master | `channels` | `channel_id` | Katalog kanal penjualan; `kanal` dan `kode` unik. |
| Master | `suppliers` | `supplier_code` | Pemasok dan asumsi lead time. |
| Master | `products` | `sku` | Master SKU, kemasan induk, harga acuan, pemasok, dan status aktif. `product_id` unik. |
| Master | `bundle_components` | `(sku_paket, sku_komponen)` | Komposisi paket, junction antardua SKU. |
| Master | `product_price_history` | `(jenis_harga, sku, bulan)` | Riwayat harga per jenis, SKU, dan bulan. |
| Operasional | `import_batches` | `batch_id` | Metadata impor dan jumlah baris hasilnya. |
| Transaksi | `transactions` | `transaction_id` | Header nota atau pesanan. |
| Transaksi | `transaction_items` | `item_id` | Baris barang terjual. |
| Transaksi | `online_item_financials` | `item_id` | Rincian finansial opsional untuk baris penjualan online; `item_id` juga FK. |
| Stok | `stock_movement_types` | `jenis` | Katalog jenis dan arah mutasi stok. |
| Stok | `stock_movements` | `movement_id` | Buku besar mutasi stok bertanda positif/negatif. |
| Stok | `stock_opname` | `(tanggal, sku)` | Hasil hitung fisik dan selisih per hari serta SKU. |
| Stok | `reorder_settings` | `sku` | Ambang pesan ulang dan stok pengaman per SKU. |
| Pemasaran | `marketplace_metrics` | `(periode, kanal, sku)` | Metrik marketplace per bulan, kanal, dan SKU. |
| Kualitas data | `product_mapping` | `(sumber, teks)` | Pemetaan teks produk sumber ke satu atau beberapa kandidat SKU. |
| Kualitas data | `laporan_ditolak` | — | Baris sumber yang ditolak beserta alasan; memang tidak memiliki PK. |
| Kualitas data | `penjualan_ambigu` | — | Penjualan ambigu yang tidak dimasukkan ke item transaksi; memang tidak memiliki PK. |
| Kualitas data | `data_status` | `kanal` | Batas data lengkap per sumber; nilai kunci juga dapat berupa sumber nonkanal. |
| Model | `model_runs` | `run_id` | Riwayat pelatihan dan penanda model aktif. |
| Model | `forecasts` | `forecast_id` | Prediksi kuantitas menurut model, SKU, kanal opsional, periode, dan granularitas. |
| Aplikasi baru | `users` | `id` | Akun, peran, dan autentikasi. `username` unik. |
| Aplikasi baru | `data_processing_runs` | `run_id` UUID | Metadata berkas, hasil pemrosesan, artefak, status, dan keputusan review. `service_run_id` unik bila terisi. |
| Aplikasi baru | `data_processing_run_events` | `event_id` | Riwayat peristiwa dan aktor pada proses/review. |
| Aplikasi baru | `stock_import_previews` | `preview_id` UUID | Pratinjau impor stok sementara milik pengguna. |
| Infrastruktur | `pgmigrations` | `id` | Riwayat penerapan migrasi `node-pg-migrate`. |

Jumlah tabel domain awal: **20**. Jumlah tabel aplikasi baru: **4**. Jumlah tabel infrastruktur: **1**.

## 3. Peta relasi

Diagram berikut merangkum relasi utama. Kardinalitas opsional mengikuti nullable pada FK; aturan hapus rinci tercantum di lampiran constraint.

```mermaid
erDiagram
  suppliers |o--o{ products : supplier_utama
  products |o--o{ products : sku_induk
  products ||--o{ bundle_components : paket_atau_komponen
  products ||--o{ product_price_history : riwayat_harga
  channels ||--o{ transactions : kanal
  import_batches |o--o{ transactions : batch_id
  transactions ||--o{ transaction_items : item
  products ||--o{ transaction_items : sku
  transaction_items ||--o| online_item_financials : rincian_online
  products ||--o{ stock_movements : sku
  stock_movement_types ||--o{ stock_movements : jenis
  products ||--o{ stock_opname : sku
  products ||--o| reorder_settings : sku
  products ||--o{ marketplace_metrics : sku
  model_runs ||--o{ forecasts : run_id
  products ||--o{ forecasts : sku
  users |o--o{ data_processing_runs : pemohon_atau_peninjau
  data_processing_runs ||--o{ data_processing_run_events : peristiwa
  users ||--o{ stock_import_previews : pemilik
```

`bundle_components` memiliki **dua FK** ke `products`; satu sebagai paket dan satu sebagai komponen. `online_item_financials` memakai `item_id` sebagai PK sekaligus FK, sehingga setiap `transaction_items` memiliki paling banyak satu rincian finansial online. `laporan_ditolak` dan `penjualan_ambigu` tidak memiliki PK pada rancangan maupun skema terpasang.

## 4. View dan turunan data

| View | Status pada ERD v4 | Sumber utama | Makna hasil |
|---|---|---|---|
| `v_stok_saat_ini` | Dasar | `products`, `stock_movements` | Saldo stok setiap SKU, termasuk SKU tanpa mutasi dengan stok 0. |
| `v_penjualan_harian` | Dasar | `transaction_items` | Penjualan per tanggal, kanal, SKU. |
| `v_harga_terbaru` | Dasar | `product_price_history` | Harga pada bulan terakhir untuk setiap SKU dan jenis harga. |
| `v_kartu_stok` | Usulan, kini terpasang | Mutasi, produk, jenis mutasi | Riwayat mutasi dan saldo berjalan per SKU. |
| `v_ketersediaan_paket` | Usulan, kini terpasang | Produk, komponen paket, saldo stok | Paket jadi serta kapasitas rakit dari komponen. |
| `v_saran_pemecahan` | Usulan, kini terpasang | Produk induk/kemasan, saldo, pengaturan reorder | Saran jumlah kemasan ketika stok kemasan di bawah ambang. |
| `v_rekomendasi_restok` | Usulan, kini terpasang | Produk, pemasok, reorder, stok, forecast aktif | Kebutuhan dan saran pembelian berdasarkan prediksi 30 hari serta stok. |
| `v_dataset_latih` | Usulan, kini terpasang | Penjualan harian, mutasi, status data | Dataset hingga batas lengkap dengan penanda stockout. |
| `v_proyeksi_stok` | Usulan, kini terpasang | Produk, stok, forecast aktif | Rata-rata permintaan harian dan estimasi tanggal habis. |
| `v_perubahan_permintaan` | Usulan, kini terpasang | Transaksi, forecast aktif, produk | Perbandingan aktual 30 hari dan prediksi 30 hari sesudah tanggal acuan data. |
| `v_keyakinan_model` | Usulan, kini terpasang | `model_runs` | Metrik model aktif dan estimasi akurasi dari WAPE. |

View adalah perhitungan saat dibaca, bukan tabel hasil yang disimpan. Kinerja dan hasilnya bergantung pada volume data, nilai `CURRENT_DATE`, dan penanda model aktif.

## 5. Aturan data dan integritas saat ini

- **Identitas produk:** `products.sku` adalah kunci lintas domain. `product_id` tetap unik dan kini diisi sequence secara default. `sku_induk` mengacu ke produk lain untuk kemasan hasil pecah.
- **Penjualan:** `transaction_items.qty > 0` ditegakkan CHECK. `transactions.order_no_generated` menandai nota yang dibuat sistem; metrik jumlah transaksi offline harus memperhatikan penanda ini.
- **Stok:** `stock_movements.qty` positif berarti masuk dan negatif berarti keluar menurut konvensi aplikasi; stok saat ini adalah jumlah mutasi per SKU. Database tidak memiliki CHECK yang mengikat tanda `qty` ke `stock_movement_types.arah`.
- **Tanggal:** tanggal penjualan online memakai tanggal pesanan pada transaksi. Mutasi `SALE_ONLINE` memakai tanggal akhir bulan laporan dan menyimpan tanggal pesanan asli pada `order_date`.
- **Harga:** `products` menyimpan harga acuan saat ini, sementara `product_price_history` menyimpan riwayat harga bulanan. Pernyataan ERD v4 bahwa harga *hanya* ada pada tabel riwayat perlu diperbaiki.
- **Model:** `model_runs.aktif` menandai model yang digunakan. Database belum menegakkan batas maksimal satu baris aktif melalui unique index parsial.
- **Data Processing:** `data_processing_runs` menyimpan metadata dan manifest, bukan seluruh isi CSV hasil pemrosesan. Keputusan review dan peristiwa tercatat terpisah; status `approved` tidak dengan sendirinya berarti data telah dimuat ke tabel operasional.
- **Jenis nilai:** status, peran, arah mutasi, jenis harga, dan granularitas memakai `VARCHAR` dengan CHECK; tidak ada tipe `ENUM` PostgreSQL khusus.

## 6. Perubahan dari rancangan awal

| Elemen | ERD v4 / SQL awal | Skema terpasang | Implikasi dokumentasi |
|---|---|---|---|
| `stock_movement_types.arah` | `VARCHAR(5)` | `VARCHAR(10)` | Wajib diperbarui. Nilai sah `KELUAR` berisi 6 karakter dan gagal masuk jika SQL awal dijalankan apa adanya. |
| `products.satuan_beli` | `VARCHAR(30)` | `VARCHAR(60)` | Perbarui batas panjang pada kamus dan DDL acuan. |
| `products.is_active` | Tidak ada | `BOOLEAN NOT NULL DEFAULT TRUE` | Tambahkan status aktif ke ERD dan kamus. |
| `stock_opname.alasan_selisih` | Tidak ada | `VARCHAR(50)` nullable | Tambahkan alasan selisih opname. |
| Enam ID integer | `INT` tanpa default | Sequence otomatis pada `channels.channel_id`, `products.product_id`, `import_batches.batch_id`, `stock_movements.movement_id`, `model_runs.run_id`, `forecasts.forecast_id` | Jelaskan bahwa aplikasi dapat mengandalkan nilai default. |
| Delapan FK | Tanpa tindakan hapus eksplisit | `CASCADE` atau `RESTRICT` eksplisit | Cantumkan kebijakan penghapusan di diagram fisik. |
| `v_stok_saat_ini` | Hanya SKU yang punya mutasi | Semua SKU, stok nol bila belum ada mutasi | Perbarui definisi view acuan. |
| Entitas aplikasi | Tidak ada | Empat tabel aplikasi | Tambahkan diagram akun, pemrosesan/review, dan pratinjau impor. |

`product_mapping.sku_hasil` dapat memuat beberapa SKU dalam satu nilai, dan `data_status.kanal` dapat berisi sumber nonkanal. Keduanya **bukan** FK yang hilang dari `products` atau `channels`.

## 7. Catatan risiko rancangan dan tindak lanjut

1. **Perbaiki dokumen SQL awal** sebelum dipakai sebagai skrip instalasi: `arah VARCHAR(5)` bertentangan dengan seed `KELUAR`. Gunakan migrasi terpasang sebagai acuan implementasi saat ini.
2. **Tetapkan kebijakan model aktif.** Bila aplikasi mensyaratkan tepat satu model aktif, dokumentasikan proses aktivasi dan pertimbangkan unique index parsial setelah evaluasi data; indeks semacam itu belum ada.
3. **Pertimbangkan identitas baris** untuk `laporan_ditolak` dan `penjualan_ambigu` bila UI membutuhkan operasi edit/hapus per baris. Penambahan PK adalah perubahan skema terpisah dan tidak dilakukan dalam laporan ini.
4. **Nyatakan batas integritas yang masih di aplikasi:** hubungan tanda qty dengan arah mutasi, kesesuaian rincian finansial online dengan item induknya, dan kemungkinan beberapa forecast pada kombinasi model/SKU/kanal/periode/granularitas belum seluruhnya dikunci oleh constraint unik lintas kolom.
5. **Versikan diagram ERD berikutnya** berdasarkan 24 entitas aplikasi/domain dan 11 view. Gambarkan `pgmigrations` pada lampiran infrastruktur, bukan ERD bisnis.

## 8. Lampiran — kamus skema fisik

Lampiran berikut dihasilkan dari katalog PostgreSQL pada tanggal pemeriksaan. `NULL` berarti kolom boleh kosong; `NN` berarti `NOT NULL`. `DEFAULT` hanya ditampilkan bila ada. Constraint PK, UNIQUE, FK, dan CHECK dirinci setelah kolom tiap tabel. Nama tipe memakai format PostgreSQL (`integer`, `character varying`, `timestamp`, dan sebagainya).

### 8.1 `bundle_components`

| Kolom | Tipe | Null | Default |
|---|---|---|---|
| `sku_paket` | `varchar(30)` | NN | - |
| `sku_komponen` | `varchar(30)` | NN | - |
| `qty_komponen_per_paket` | `numeric(10,2)` | NN | - |

**Constraint:**
- `bundle_components_pkey`: `PRIMARY KEY (sku_paket, sku_komponen)`.
- `bundle_components_sku_komponen_fkey`: `FOREIGN KEY (sku_komponen) REFERENCES products(sku) ON DELETE CASCADE`.
- `bundle_components_sku_paket_fkey`: `FOREIGN KEY (sku_paket) REFERENCES products(sku) ON DELETE CASCADE`.

### 8.2 `channels`

| Kolom | Tipe | Null | Default |
|---|---|---|---|
| `channel_id` | `integer` | NN | `nextval('channels_channel_id_seq'::regclass)` |
| `kanal` | `varchar(30)` | NN | - |
| `kode` | `varchar(5)` | NN | - |
| `jenis` | `varchar(20)` | NN | - |
| `dasar_pendapatan` | `varchar(20)` | NN | - |
| `frekuensi_data` | `varchar(30)` | NN | - |

**Constraint:**
- `channels_pkey`: `PRIMARY KEY (channel_id)`.
- `channels_kanal_key`: `UNIQUE (kanal)`.
- `channels_kode_key`: `UNIQUE (kode)`.

### 8.3 `data_processing_run_events`

| Kolom | Tipe | Null | Default |
|---|---|---|---|
| `event_id` | `bigint` | NN | `nextval('data_processing_run_events_event_id_seq'::regclass)` |
| `run_id` | `uuid` | NN | - |
| `actor_user_id` | `integer` | NULL | - |
| `actor_username` | `varchar(50)` | NULL | - |
| `event_type` | `varchar(50)` | NN | - |
| `from_status` | `varchar(20)` | NULL | - |
| `to_status` | `varchar(20)` | NULL | - |
| `note` | `text` | NULL | - |
| `metadata` | `jsonb` | NN | `'{}'::jsonb` |
| `created_at` | `timestamptz` | NN | `CURRENT_TIMESTAMP` |

**Constraint:**
- `data_processing_run_events_pkey`: `PRIMARY KEY (event_id)`.
- `data_processing_run_events_actor_user_id_fkey`: `FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE SET NULL`.
- `data_processing_run_events_run_id_fkey`: `FOREIGN KEY (run_id) REFERENCES data_processing_runs(run_id) ON DELETE CASCADE`.
- `data_processing_run_events_type_check`: `CHECK (((event_type)::text = ANY ((ARRAY['processing_started'::character varying, 'artifacts_persisted'::character varying, 'ready_for_review'::character varying, 'processing_failed'::character varying, 'review_approved'::character varying, 'review_rejected'::character varying])::text[])))`.

### 8.4 `data_processing_runs`

| Kolom | Tipe | Null | Default |
|---|---|---|---|
| `run_id` | `uuid` | NN | - |
| `service_run_id` | `uuid` | NULL | - |
| `status` | `varchar(20)` | NN | `'processing'::character varying` |
| `source_filename` | `varchar(255)` | NN | - |
| `source_size_bytes` | `bigint` | NN | - |
| `source_sha256` | `char(64)` | NN | - |
| `requested_by_user_id` | `integer` | NULL | - |
| `requested_by_username` | `varchar(50)` | NULL | - |
| `source_files` | `integer` | NULL | - |
| `source_rows` | `bigint` | NULL | - |
| `clean_rows` | `bigint` | NULL | - |
| `rejected_rows` | `bigint` | NULL | - |
| `dropped_rows` | `bigint` | NULL | - |
| `modified_rows` | `bigint` | NULL | - |
| `validation_total` | `integer` | NULL | - |
| `validation_passed` | `integer` | NULL | - |
| `validation_failed` | `integer` | NULL | - |
| `summary` | `jsonb` | NN | `'{}'::jsonb` |
| `table_manifest` | `jsonb` | NN | `'{}'::jsonb` |
| `service_expires_at` | `timestamptz` | NULL | - |
| `artifact_storage_key` | `text` | NULL | - |
| `failure_code` | `varchar(100)` | NULL | - |
| `failure_message` | `text` | NULL | - |
| `created_at` | `timestamptz` | NN | `CURRENT_TIMESTAMP` |
| `updated_at` | `timestamptz` | NN | `CURRENT_TIMESTAMP` |
| `processing_finished_at` | `timestamptz` | NULL | - |
| `review_decision` | `varchar(20)` | NULL | - |
| `review_note` | `text` | NULL | - |
| `reviewed_by_user_id` | `integer` | NULL | - |
| `reviewed_by_username` | `varchar(50)` | NULL | - |
| `reviewed_at` | `timestamptz` | NULL | - |

**Constraint:**
- `data_processing_runs_pkey`: `PRIMARY KEY (run_id)`.
- `data_processing_runs_service_run_id_key`: `UNIQUE (service_run_id)`.
- `data_processing_runs_requested_by_user_id_fkey`: `FOREIGN KEY (requested_by_user_id) REFERENCES users(id) ON DELETE SET NULL`.
- `data_processing_runs_reviewed_by_user_id_fkey`: `FOREIGN KEY (reviewed_by_user_id) REFERENCES users(id) ON DELETE SET NULL`.
- `data_processing_runs_counts_check`: `CHECK ((((source_files IS NULL) OR (source_files >= 0)) AND ((source_rows IS NULL) OR (source_rows >= 0)) AND ((clean_rows IS NULL) OR (clean_rows >= 0)) AND ((rejected_rows IS NULL) OR (rejected_rows >= 0)) AND ((dropped_rows IS NULL) OR (dropped_rows >= 0)) AND ((modified_rows IS NULL) OR (modified_rows >= 0)) AND ((validation_total IS NULL) OR (validation_total >= 0)) AND ((validation_passed IS NULL) OR (validation_passed >= 0)) AND ((validation_failed IS NULL) OR (validation_failed >= 0))))`.
- `data_processing_runs_review_decision_check`: `CHECK (((review_decision IS NULL) OR ((review_decision)::text = ANY ((ARRAY['approved'::character varying, 'rejected'::character varying])::text[]))))`.
- `data_processing_runs_review_status_consistency_check`: `CHECK (((((status)::text <> ALL ((ARRAY['approved'::character varying, 'rejected'::character varying])::text[])) AND (review_decision IS NULL)) OR (((status)::text = 'approved'::text) AND ((review_decision)::text = 'approved'::text) AND (reviewed_at IS NOT NULL) AND (review_note IS NOT NULL)) OR (((status)::text = 'rejected'::text) AND ((review_decision)::text = 'rejected'::text) AND (reviewed_at IS NOT NULL) AND (review_note IS NOT NULL)) OR ((status)::text = ANY ((ARRAY['importing'::character varying, 'completed'::character varying])::text[]))))`.
- `data_processing_runs_size_check`: `CHECK ((source_size_bytes >= 0))`.
- `data_processing_runs_status_check`: `CHECK (((status)::text = ANY ((ARRAY['processing'::character varying, 'needs_review'::character varying, 'approved'::character varying, 'rejected'::character varying, 'importing'::character varying, 'completed'::character varying, 'failed'::character varying, 'expired'::character varying])::text[])))`.

### 8.5 `data_status`

| Kolom | Tipe | Null | Default |
|---|---|---|---|
| `kanal` | `varchar(60)` | NN | - |
| `periode_mulai` | `date` | NN | - |
| `data_complete_until` | `date` | NN | - |
| `catatan` | `varchar(500)` | NULL | - |

**Constraint:**
- `data_status_pkey`: `PRIMARY KEY (kanal)`.

### 8.6 `forecasts`

| Kolom | Tipe | Null | Default |
|---|---|---|---|
| `forecast_id` | `integer` | NN | `nextval('forecasts_forecast_id_seq'::regclass)` |
| `run_id` | `integer` | NN | - |
| `sku` | `varchar(30)` | NN | - |
| `kanal` | `varchar(30)` | NULL | - |
| `periode` | `date` | NN | - |
| `granularitas` | `varchar(10)` | NN | - |
| `qty_prediksi` | `numeric(12,2)` | NN | - |
| `qty_bawah` | `numeric(12,2)` | NULL | - |
| `qty_atas` | `numeric(12,2)` | NULL | - |
| `dibuat_pada` | `timestamp` | NULL | - |

**Constraint:**
- `forecasts_pkey`: `PRIMARY KEY (forecast_id)`.
- `forecasts_kanal_fkey`: `FOREIGN KEY (kanal) REFERENCES channels(kanal)`.
- `forecasts_run_id_fkey`: `FOREIGN KEY (run_id) REFERENCES model_runs(run_id) ON DELETE RESTRICT`.
- `forecasts_sku_fkey`: `FOREIGN KEY (sku) REFERENCES products(sku) ON DELETE RESTRICT`.
- `forecasts_granularitas_check`: `CHECK (((granularitas)::text = ANY ((ARRAY['harian'::character varying, 'mingguan'::character varying, 'bulanan'::character varying])::text[])))`.

### 8.7 `import_batches`

| Kolom | Tipe | Null | Default |
|---|---|---|---|
| `batch_id` | `integer` | NN | `nextval('import_batches_batch_id_seq'::regclass)` |
| `jenis_impor` | `varchar(20)` | NN | - |
| `kanal` | `varchar(30)` | NULL | - |
| `nama_berkas` | `varchar(200)` | NN | - |
| `periode_mulai` | `date` | NULL | - |
| `periode_akhir` | `date` | NULL | - |
| `data_complete_until` | `date` | NULL | - |
| `baris_total` | `integer` | NN | `0` |
| `baris_baru` | `integer` | NN | `0` |
| `baris_duplikat` | `integer` | NN | `0` |
| `baris_ditolak` | `integer` | NN | `0` |
| `status` | `varchar(15)` | NN | - |
| `diimpor_oleh` | `varchar(60)` | NULL | - |
| `diimpor_pada` | `timestamp` | NULL | - |

**Constraint:**
- `import_batches_pkey`: `PRIMARY KEY (batch_id)`.
- `import_batches_kanal_fkey`: `FOREIGN KEY (kanal) REFERENCES channels(kanal)`.
- `import_batches_status_check`: `CHECK (((status)::text = ANY ((ARRAY['berhasil'::character varying, 'sebagian'::character varying, 'gagal'::character varying])::text[])))`.

### 8.8 `laporan_ditolak`

| Kolom | Tipe | Null | Default |
|---|---|---|---|
| `tahap` | `varchar(30)` | NN | - |
| `berkas` | `varchar(200)` | NN | - |
| `baris_excel` | `integer` | NULL | - |
| `teks` | `varchar(300)` | NULL | - |
| `alasan` | `varchar(300)` | NN | - |
| `rincian_harga` | `varchar(500)` | NULL | - |
| `jenis_alasan` | `varchar(80)` | NN | - |
| `batch_id` | `integer` | NULL | - |

**Constraint:**
- `laporan_ditolak_batch_id_fkey`: `FOREIGN KEY (batch_id) REFERENCES import_batches(batch_id)`.

### 8.9 `marketplace_metrics`

| Kolom | Tipe | Null | Default |
|---|---|---|---|
| `periode` | `varchar(7)` | NN | - |
| `periode_mulai` | `date` | NN | - |
| `periode_akhir` | `date` | NN | - |
| `kanal` | `varchar(30)` | NN | - |
| `sku` | `varchar(30)` | NN | - |
| `impresi` | `integer` | NULL | - |
| `klik` | `integer` | NULL | - |
| `pesanan` | `integer` | NULL | - |
| `rating` | `numeric(3,2)` | NULL | - |
| `jumlah_ulasan` | `integer` | NULL | - |
| `harga_tayang` | `numeric(14,2)` | NULL | - |
| `aturan_sku` | `varchar(80)` | NULL | - |
| `sku_inferred` | `boolean` | NN | `false` |
| `berkas` | `varchar(200)` | NULL | - |
| `baris_excel` | `integer` | NULL | - |
| `batch_id` | `integer` | NULL | - |

**Constraint:**
- `marketplace_metrics_pkey`: `PRIMARY KEY (periode, kanal, sku)`.
- `marketplace_metrics_batch_id_fkey`: `FOREIGN KEY (batch_id) REFERENCES import_batches(batch_id)`.
- `marketplace_metrics_kanal_fkey`: `FOREIGN KEY (kanal) REFERENCES channels(kanal)`.
- `marketplace_metrics_sku_fkey`: `FOREIGN KEY (sku) REFERENCES products(sku)`.

### 8.10 `model_runs`

| Kolom | Tipe | Null | Default |
|---|---|---|---|
| `run_id` | `integer` | NN | `nextval('model_runs_run_id_seq'::regclass)` |
| `nama_model` | `varchar(40)` | NN | - |
| `versi_model` | `varchar(30)` | NULL | - |
| `dilatih_pada` | `timestamp` | NULL | - |
| `train_mulai` | `date` | NULL | - |
| `train_selesai` | `date` | NULL | - |
| `test_mulai` | `date` | NULL | - |
| `test_selesai` | `date` | NULL | - |
| `wape` | `numeric(8,4)` | NULL | - |
| `mape` | `numeric(8,4)` | NULL | - |
| `rmse` | `numeric(14,4)` | NULL | - |
| `aktif` | `boolean` | NN | `false` |

**Constraint:**
- `model_runs_pkey`: `PRIMARY KEY (run_id)`.

### 8.11 `online_item_financials`

| Kolom | Tipe | Null | Default |
|---|---|---|---|
| `item_id` | `varchar(40)` | NN | - |
| `transaction_id` | `varchar(60)` | NN | - |
| `kanal` | `varchar(30)` | NN | - |
| `bulan_laporan` | `varchar(7)` | NN | - |
| `order_date` | `date` | NN | - |
| `sku` | `varchar(30)` | NN | - |
| `qty` | `integer` | NN | - |
| `bruto` | `numeric(16,2)` | NN | - |
| `rp_diskon` | `numeric(16,2)` | NN | - |
| `rp_diskon_platform` | `numeric(16,2)` | NN | - |
| `netto` | `numeric(16,2)` | NN | - |
| `ongkir` | `numeric(14,2)` | NULL | - |
| `promo_ongkir` | `numeric(14,2)` | NULL | - |
| `biaya_program_ongkir` | `numeric(14,2)` | NULL | - |
| `sisa_ongkir_pembeli` | `numeric(14,2)` | NULL | - |
| `komisi_platform` | `numeric(14,2)` | NN | - |
| `komisi_dihitung_balik` | `boolean` | NN | `false` |
| `komisi_affiliator` | `numeric(14,2)` | NN | - |
| `laba_kotor` | `numeric(16,2)` | NN | - |
| `hpp_total` | `numeric(16,2)` | NN | - |
| `biaya_packing` | `numeric(14,2)` | NN | - |
| `laba_bersih` | `numeric(16,2)` | NN | - |

**Constraint:**
- `online_item_financials_pkey`: `PRIMARY KEY (item_id)`.
- `online_item_financials_item_id_fkey`: `FOREIGN KEY (item_id) REFERENCES transaction_items(item_id)`.
- `online_item_financials_kanal_fkey`: `FOREIGN KEY (kanal) REFERENCES channels(kanal)`.
- `online_item_financials_sku_fkey`: `FOREIGN KEY (sku) REFERENCES products(sku)`.
- `online_item_financials_transaction_id_fkey`: `FOREIGN KEY (transaction_id) REFERENCES transactions(transaction_id)`.

### 8.12 `penjualan_ambigu`

| Kolom | Tipe | Null | Default |
|---|---|---|---|
| `tanggal` | `date` | NN | - |
| `bulan` | `varchar(7)` | NN | - |
| `kanal` | `varchar(30)` | NN | - |
| `teks_asli` | `varchar(200)` | NULL | - |
| `qty` | `numeric(12,2)` | NN | - |
| `subtotal` | `numeric(16,2)` | NN | - |
| `sku_kandidat` | `varchar(300)` | NN | - |
| `alasan` | `varchar(300)` | NULL | - |
| `berkas` | `varchar(200)` | NULL | - |
| `baris_excel` | `integer` | NULL | - |

**Constraint:**
- `penjualan_ambigu_kanal_fkey`: `FOREIGN KEY (kanal) REFERENCES channels(kanal)`.

### 8.13 `pgmigrations`

| Kolom | Tipe | Null | Default |
|---|---|---|---|
| `id` | `integer` | NN | `nextval('pgmigrations_id_seq'::regclass)` |
| `name` | `varchar(255)` | NN | - |
| `run_on` | `timestamp` | NN | - |

**Constraint:**
- `pgmigrations_pkey`: `PRIMARY KEY (id)`.

### 8.14 `product_mapping`

| Kolom | Tipe | Null | Default |
|---|---|---|---|
| `sumber` | `varchar(30)` | NN | - |
| `teks` | `varchar(200)` | NN | - |
| `contoh_teks_asli` | `varchar(200)` | NULL | - |
| `jumlah_baris` | `integer` | NN | - |
| `baris_masuk` | `integer` | NN | - |
| `aturan` | `varchar(120)` | NULL | - |
| `sku_hasil` | `varchar(200)` | NULL | - |
| `status` | `varchar(20)` | NN | - |

**Constraint:**
- `product_mapping_pkey`: `PRIMARY KEY (sumber, teks)`.
- `product_mapping_status_check`: `CHECK (((status)::text = ANY ((ARRAY['masuk'::character varying, 'ditolak'::character varying, 'sebagian ditolak'::character varying])::text[])))`.

### 8.15 `product_price_history`

| Kolom | Tipe | Null | Default |
|---|---|---|---|
| `jenis_harga` | `varchar(15)` | NN | - |
| `sku` | `varchar(30)` | NN | - |
| `bulan` | `date` | NN | - |
| `harga` | `numeric(14,2)` | NN | - |
| `jumlah_transaksi` | `integer` | NN | - |

**Constraint:**
- `product_price_history_pkey`: `PRIMARY KEY (jenis_harga, sku, bulan)`.
- `product_price_history_sku_fkey`: `FOREIGN KEY (sku) REFERENCES products(sku) ON DELETE RESTRICT`.
- `product_price_history_jenis_harga_check`: `CHECK (((jenis_harga)::text = ANY ((ARRAY['jual_offline'::character varying, 'jual_online'::character varying, 'beli'::character varying])::text[])))`.

### 8.16 `products`

| Kolom | Tipe | Null | Default |
|---|---|---|---|
| `sku` | `varchar(30)` | NN | - |
| `product_id` | `integer` | NN | `nextval('products_product_id_seq'::regclass)` |
| `nama` | `varchar(150)` | NN | - |
| `kategori` | `varchar(60)` | NULL | - |
| `is_sellable` | `boolean` | NN | - |
| `is_bundle` | `boolean` | NN | - |
| `satuan_stok` | `varchar(10)` | NN | - |
| `kelompok_induk` | `integer` | NULL | - |
| `nama_induk` | `varchar(150)` | NULL | - |
| `sku_induk` | `varchar(30)` | NULL | - |
| `faktor_ke_induk` | `numeric(10,4)` | NULL | - |
| `is_induk_pemecahan` | `boolean` | NN | - |
| `base_unit` | `varchar(5)` | NULL | - |
| `faktor` | `numeric(10,4)` | NULL | - |
| `isi_per_pembelian` | `numeric(10,2)` | NULL | - |
| `satuan_beli` | `varchar(60)` | NULL | - |
| `harga_kulakan` | `numeric(14,2)` | NULL | - |
| `hpp` | `numeric(14,2)` | NULL | - |
| `harga_jual_online` | `numeric(14,2)` | NULL | - |
| `harga_jual_offline` | `numeric(14,2)` | NULL | - |
| `sumber_harga` | `varchar(20)` | NULL | - |
| `supplier_utama` | `varchar(10)` | NULL | - |
| `is_active` | `boolean` | NN | `true` |

**Constraint:**
- `products_pkey`: `PRIMARY KEY (sku)`.
- `products_product_id_key`: `UNIQUE (product_id)`.
- `products_sku_induk_fkey`: `FOREIGN KEY (sku_induk) REFERENCES products(sku) ON DELETE RESTRICT`.
- `products_supplier_utama_fkey`: `FOREIGN KEY (supplier_utama) REFERENCES suppliers(supplier_code) ON DELETE RESTRICT`.

### 8.17 `reorder_settings`

| Kolom | Tipe | Null | Default |
|---|---|---|---|
| `sku` | `varchar(30)` | NN | - |
| `stok_minimum_manual` | `numeric(12,2)` | NULL | - |
| `titik_pesan_ulang` | `numeric(12,2)` | NULL | - |
| `stok_pengaman` | `numeric(12,2)` | NULL | - |
| `lead_time_hari` | `integer` | NULL | - |
| `sumber_lead_time` | `varchar(20)` | NULL | - |
| `level_layanan` | `numeric(4,3)` | NULL | - |
| `diperbarui_pada` | `timestamp` | NULL | - |

**Constraint:**
- `reorder_settings_pkey`: `PRIMARY KEY (sku)`.
- `reorder_settings_sku_fkey`: `FOREIGN KEY (sku) REFERENCES products(sku) ON DELETE CASCADE`.

### 8.18 `stock_import_previews`

| Kolom | Tipe | Null | Default |
|---|---|---|---|
| `preview_id` | `uuid` | NN | - |
| `requested_by_user_id` | `integer` | NN | - |
| `requested_by_username` | `varchar(50)` | NN | - |
| `nama_berkas` | `varchar(200)` | NN | - |
| `preview_data` | `jsonb` | NN | - |
| `created_at` | `timestamptz` | NN | `CURRENT_TIMESTAMP` |
| `expires_at` | `timestamptz` | NN | - |
| `consumed_at` | `timestamptz` | NULL | - |

**Constraint:**
- `stock_import_previews_pkey`: `PRIMARY KEY (preview_id)`.
- `fk_stock_import_previews_user`: `FOREIGN KEY (requested_by_user_id) REFERENCES users(id) ON DELETE CASCADE`.
- `chk_stock_import_previews_consumed`: `CHECK (((consumed_at IS NULL) OR (consumed_at >= created_at)))`.
- `chk_stock_import_previews_data`: `CHECK ((jsonb_typeof(preview_data) = 'object'::text))`.
- `chk_stock_import_previews_expiration`: `CHECK ((expires_at > created_at))`.

### 8.19 `stock_movement_types`

| Kolom | Tipe | Null | Default |
|---|---|---|---|
| `jenis` | `varchar(20)` | NN | - |
| `arah` | `varchar(10)` | NN | - |
| `keterangan` | `varchar(200)` | NN | - |

**Constraint:**
- `stock_movement_types_pkey`: `PRIMARY KEY (jenis)`.
- `stock_movement_types_arah_check`: `CHECK (((arah)::text = ANY ((ARRAY['MASUK'::character varying, 'KELUAR'::character varying, 'ADJ'::character varying])::text[])))`.

### 8.20 `stock_movements`

| Kolom | Tipe | Null | Default |
|---|---|---|---|
| `movement_id` | `integer` | NN | `nextval('stock_movements_movement_id_seq'::regclass)` |
| `tanggal` | `date` | NN | - |
| `sku` | `varchar(30)` | NN | - |
| `jenis` | `varchar(20)` | NN | - |
| `qty` | `numeric(12,2)` | NN | - |
| `ref` | `varchar(80)` | NULL | - |
| `sumber` | `varchar(200)` | NULL | - |
| `order_date` | `date` | NULL | - |
| `batch_id` | `integer` | NULL | - |

**Constraint:**
- `stock_movements_pkey`: `PRIMARY KEY (movement_id)`.
- `stock_movements_batch_id_fkey`: `FOREIGN KEY (batch_id) REFERENCES import_batches(batch_id)`.
- `stock_movements_jenis_fkey`: `FOREIGN KEY (jenis) REFERENCES stock_movement_types(jenis)`.
- `stock_movements_sku_fkey`: `FOREIGN KEY (sku) REFERENCES products(sku)`.

### 8.21 `stock_opname`

| Kolom | Tipe | Null | Default |
|---|---|---|---|
| `tanggal` | `date` | NN | - |
| `sku` | `varchar(30)` | NN | - |
| `stok_fisik` | `numeric(12,2)` | NN | - |
| `stok_sistem` | `numeric(12,2)` | NULL | - |
| `selisih` | `numeric(12,2)` | NULL | - |
| `satuan_stok` | `varchar(10)` | NULL | - |
| `catatan` | `varchar(200)` | NULL | - |
| `aturan_sku` | `varchar(80)` | NULL | - |
| `berkas` | `varchar(200)` | NULL | - |
| `baris_excel` | `integer` | NULL | - |
| `batch_id` | `integer` | NULL | - |
| `alasan_selisih` | `varchar(50)` | NULL | - |

**Constraint:**
- `stock_opname_pkey`: `PRIMARY KEY (tanggal, sku)`.
- `stock_opname_batch_id_fkey`: `FOREIGN KEY (batch_id) REFERENCES import_batches(batch_id)`.
- `stock_opname_sku_fkey`: `FOREIGN KEY (sku) REFERENCES products(sku)`.

### 8.22 `suppliers`

| Kolom | Tipe | Null | Default |
|---|---|---|---|
| `supplier_code` | `varchar(10)` | NN | - |
| `nama_supplier` | `varchar(80)` | NN | - |
| `kelompok_produk` | `varchar(60)` | NULL | - |
| `lead_time_hari` | `integer` | NULL | - |

**Constraint:**
- `suppliers_pkey`: `PRIMARY KEY (supplier_code)`.

### 8.23 `transaction_items`

| Kolom | Tipe | Null | Default |
|---|---|---|---|
| `item_id` | `varchar(40)` | NN | - |
| `transaction_id` | `varchar(60)` | NN | - |
| `kanal` | `varchar(30)` | NN | - |
| `tanggal` | `date` | NN | - |
| `sku` | `varchar(30)` | NN | - |
| `qty` | `integer` | NN | - |
| `harga_satuan` | `numeric(14,2)` | NN | - |
| `diskon_rp` | `numeric(14,2)` | NN | `0` |
| `revenue` | `numeric(16,2)` | NN | - |
| `berkas` | `varchar(200)` | NULL | - |
| `baris_excel` | `integer` | NULL | - |
| `batch_id` | `integer` | NULL | - |

**Constraint:**
- `transaction_items_pkey`: `PRIMARY KEY (item_id)`.
- `transaction_items_batch_id_fkey`: `FOREIGN KEY (batch_id) REFERENCES import_batches(batch_id)`.
- `transaction_items_kanal_fkey`: `FOREIGN KEY (kanal) REFERENCES channels(kanal)`.
- `transaction_items_sku_fkey`: `FOREIGN KEY (sku) REFERENCES products(sku)`.
- `transaction_items_transaction_id_fkey`: `FOREIGN KEY (transaction_id) REFERENCES transactions(transaction_id)`.
- `transaction_items_qty_check`: `CHECK ((qty > 0))`.

### 8.24 `transactions`

| Kolom | Tipe | Null | Default |
|---|---|---|---|
| `transaction_id` | `varchar(60)` | NN | - |
| `kanal` | `varchar(30)` | NN | - |
| `tanggal` | `date` | NN | - |
| `jumlah_item` | `integer` | NN | - |
| `total_qty` | `integer` | NN | - |
| `total_revenue` | `numeric(16,2)` | NN | - |
| `order_no_generated` | `boolean` | NN | `false` |
| `batch_id` | `integer` | NULL | - |

**Constraint:**
- `transactions_pkey`: `PRIMARY KEY (transaction_id)`.
- `transactions_batch_id_fkey`: `FOREIGN KEY (batch_id) REFERENCES import_batches(batch_id)`.
- `transactions_kanal_fkey`: `FOREIGN KEY (kanal) REFERENCES channels(kanal)`.

### 8.25 `users`

| Kolom | Tipe | Null | Default |
|---|---|---|---|
| `id` | `integer` | NN | `nextval('users_id_seq'::regclass)` |
| `username` | `varchar(50)` | NN | - |
| `password_hash` | `varchar(255)` | NN | - |
| `name` | `varchar(100)` | NN | - |
| `role` | `varchar(20)` | NN | - |
| `created_at` | `timestamp` | NN | `CURRENT_TIMESTAMP` |
| `updated_at` | `timestamp` | NN | `CURRENT_TIMESTAMP` |

**Constraint:**
- `users_pkey`: `PRIMARY KEY (id)`.
- `users_username_key`: `UNIQUE (username)`.
- `users_role_check`: `CHECK (((role)::text = ANY ((ARRAY['admin'::character varying, 'owner'::character varying, 'co-owner'::character varying])::text[])))`.

