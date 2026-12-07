# API Sales Analytics

API ini menyediakan data untuk halaman **Sales Analytics** SuburOnline. Cara menghitungnya sama dengan notebook `02_eda.ipynb` (Q1, Q2, Q3, Q10), jadi angkanya sama dengan notebook. API hanya **membaca** data, tidak pernah menulis atau mengubah apa pun.

## Sumber data

| Kondisi | Data dibaca dari |
| --- | --- |
| `DATABASE_URL` diisi | Database PostgreSQL tim (tempat hasil import disimpan) |
| `DATABASE_URL` kosong | CSV hasil wrangling di folder `data/` (untuk mencoba tanpa database) |

Halaman `http://localhost:8002/` menunjukkan sumber yang sedang dipakai (`"sumber_data": "PostgreSQL"` atau `"CSV"`).

API memuat ulang data sendiri jika isinya berubah (misalnya setelah admin meng-import data bulan baru), jadi tidak perlu di-restart. Untuk database, API mengecek ringkasan kecil (jumlah baris, tanggal terakhir, total omzet) setiap ada request. Jika database sedang tidak bisa dihubungi atau data baru gagal dibaca, API tetap menjawab dengan data terakhir yang berhasil dimuat.

### Tabel dan kolom yang dibaca

Tabel atau kolom baru boleh ditambahkan di database. Yang tidak boleh adalah mengganti nama atau menghapus kolom berikut:

| Tabel | Kolom |
| --- | --- |
| `products` | `sku`, `nama`, `kategori`, `is_sellable`, `is_bundle`, `sku_induk`, `faktor_ke_induk`, `hpp` |
| `transaction_items` | `transaction_id`, `kanal`, `tanggal`, `sku`, `qty`, `revenue` |
| `online_item_financials` | `kanal`, `order_date`, `sku`, `netto`, `laba_bersih` |
| `marketplace_metrics` | `periode_mulai`, `kanal`, `sku`, `impresi`, `klik`, `pesanan` |
| `product_price_history` | `jenis_harga`, `sku`, `bulan`, `harga` |
| `bundle_components` | `sku_paket`, `sku_komponen`, `qty_komponen_per_paket` |

Supaya semua section ikut ter-update setelah import bulan baru, import perlu mengisi `transaction_items` (semua section penjualan), `online_item_financials` (margin kanal online), `marketplace_metrics` (Performa Marketplace dan Klik Tinggi Konversi Rendah), dan `product_price_history` jenis `beli` (HPP offline; jika tidak diisi, dipakai harga beli terakhir yang ada).

## Isi folder

| File | Isi |
| --- | --- |
| `main.py` | Daftar endpoint, pengecekan filter periode, CORS, export Excel |
| `hitung.py` | Rumus setiap section |
| `sumber_data.py` | Memuat data dari PostgreSQL (atau CSV) dan menghitung laba per baris penjualan |
| `requirements.txt` | Library Python yang dibutuhkan |
| `.env.example` | Contoh pengaturan; salin menjadi `.env` |

## Cara menjalankan

Butuh Python 3.13 (sesuai panduan onboarding tim). Semua perintah dijalankan **dari dalam folder `apps/analytics-service`**.

1. Buat virtual environment dan install library (cukup sekali):
   ```powershell
   python -m venv venv

   # Windows (PowerShell):
   .\venv\Scripts\activate
   # Windows (Git Bash):
   source venv/Scripts/activate

   pip install -r requirements.txt
   ```
2. Salin `.env.example` menjadi `.env` (PowerShell: `Copy-Item .env.example .env`), lalu isi `DATABASE_URL` dengan alamat database tim. Contoh:
   ```
   DATABASE_URL=postgresql://nama_user:password@alamat-host:5432/nama_database?sslmode=require
   ```
   File `.env` berisi password, jadi tidak ikut ke GitHub (sudah ada di `.gitignore`).
3. Jalankan API:
   ```powershell
   python -m uvicorn main:app --reload --port 8002
   ```
   Di terminal akan muncul baris seperti `Data dimuat dari PostgreSQL: 59946 baris penjualan, 2023-11 sampai 2026-10`.

Port 8002 dipakai karena di repo tim port 8000 sudah dipakai `ml-service` dan 8001 dicadangkan untuk data processing.

- API: `http://localhost:8002`
- Dokumentasi interaktif (bisa dicoba langsung di browser): `http://localhost:8002/docs`

**Mencoba tanpa database:** kosongkan `DATABASE_URL`, lalu taruh CSV hasil wrangling (isi `data/processed/` dari repo data science) di folder `data/` di dalam folder ini. Folder `data/` tidak ikut ke GitHub.

### Pengaturan

Semua bisa diisi di file `.env`.

| Variabel | Bawaan | Kegunaan |
| --- | --- | --- |
| `DATABASE_URL` | kosong (pakai CSV) | Alamat database PostgreSQL. Awalan `postgres://` dan `postgresql://` sama-sama bisa. Sebaiknya memakai user database yang hanya punya akses baca |
| `SERVICE_API_KEY` | kosong (terbuka) | Kunci antarlayanan. Jika diisi, setiap request ke `/sales/...` wajib membawa header `X-Service-Key` dengan nilai yang sama; dipakai saat API dipanggil lewat Backend Express. Di halaman `/docs`, isi kolom `x-service-key` untuk mencoba |
| `FRONTEND_ORIGINS` | `http://localhost:5173` | Alamat frontend yang boleh memanggil API langsung (CORS). Lebih dari satu dipisah koma |
| `DATA_DIR` | folder `data/` di sini | Lokasi CSV untuk mode tanpa database |

## Aturan umum

- Semua endpoint `/sales/...` (kecuali `/sales/periode`) menerima filter **`?mulai=YYYY-MM&akhir=YYYY-MM`**.
  - `mulai` kosong = bulan pertama data. `akhir` kosong = bulan terakhir yang sudah lengkap di semua kanal.
  - Rentang data mengikuti isi CSV, tidak ditulis mati. Saat ini Nov 2023 – Okt 2026.
  - Periode minimal **3 bulan** dan harus di dalam rentang data.
  - Jika aturan dilanggar, respons `400` dengan pesan di `detail`, misalnya `{"detail": "Periode minimal 3 bulan."}`.
- **Periode pembanding** ("vs. Previous Period") = periode dengan panjang sama tepat sebelum periode terpilih. Contoh: Mei – Okt 2026 dibandingkan dengan Nov 2025 – Apr 2026. Jika periode pembanding keluar dari rentang data, semua nilai pembanding berisi `null` (tampilkan "-").
- Angka dikirim mentah: rupiah dalam bilangan bulat, persen dalam satuan persen (`31.57` artinya 31,57%). Format tampilan dikerjakan frontend.
- `null` artinya tidak ada nilai (bukan 0), misalnya margin kanal yang belum punya penjualan di periode itu.
- Setiap respons punya objek `periode`:

```json
{
  "mulai": "2026-09", "akhir": "2026-11", "jumlah_bulan": 3,
  "pembanding_mulai": "2026-06", "pembanding_akhir": "2026-08",
  "lengkap": false,
  "kanal_belum_diupdate": [{"bulan": "2026-11", "kanal": ["Shopee", "Tokopedia", "TikTok Shop"]}],
  "peringatan": "Data beberapa kanal belum diupdate (2026-11: Shopee, Tokopedia, TikTok Shop). Angka bulan tersebut belum lengkap."
}
```

- **Bulan yang belum lengkap.** Jika suatu bulan baru di-import untuk sebagian kanal (misalnya Offline Nov 2026 sudah, marketplace belum), bulan itu tetap bisa dipilih. `lengkap` bernilai `false` dan `peringatan` berisi teks yang bisa langsung ditampilkan sebagai banner di atas halaman. Di grafik tren, kanal yang belum diupdate bernilai `null` pada bulan itu supaya garisnya tidak jatuh ke 0. Contoh di atas adalah simulasi; data saat ini lengkap sampai Okt 2026.

## Endpoint per section

| Section di UI | Endpoint |
| --- | --- |
| Pilihan periode di kanan atas | `GET /sales/periode` |
| 4 kartu KPI | `GET /sales/ringkasan` |
| Tren Omzet Penjualan per Kanal | `GET /sales/tren-kanal` |
| Proporsi Penjualan per Kanal + Keuntungan Bersih per Kanal | `GET /sales/kanal` |
| Proporsi Omzet per Kategori + Keuntungan Bersih per Kategori | `GET /sales/kategori` |
| Performa Marketplace | `GET /sales/marketplace` |
| Produk yang Sering Diklik, tetapi Jarang Dibeli | `GET /sales/klik-tinggi-konversi-rendah` |
| Peringkat Produk | `GET /sales/peringkat-produk` |
| Tombol Export | `GET /sales/export` |

### `GET /sales/periode`

Rentang data untuk mengisi pilihan periode. Tidak memakai filter.

```json
{
  "bulan_awal": "2023-11",
  "bulan_akhir": "2026-10",
  "bulan_lengkap_sampai": "2026-10",
  "minimal_bulan": 3,
  "bawaan_mulai": "2023-11",
  "bawaan_akhir": "2026-10",
  "kanal": ["Offline", "Shopee", "Tokopedia", "TikTok Shop"],
  "bulan_mulai_kanal": {"Offline": "2023-11", "Shopee": "2025-02", "Tokopedia": "2025-02", "TikTok Shop": "2025-06"},
  "bulan_terakhir_kanal": {"Offline": "2026-10", "Shopee": "2026-10", "Tokopedia": "2026-10", "TikTok Shop": "2026-10"},
  "marketplace_mulai": "2025-02"
}
```

- `bulan_akhir`: bulan terakhir yang ada datanya di kanal mana pun (batas paling akhir yang boleh dipilih).
- `bulan_lengkap_sampai` dan `bawaan_akhir`: bulan terakhir yang sudah ada di semua kanal; dipakai sebagai pilihan awal filter.
- `bulan_terakhir_kanal`: bulan terakhir yang sudah di-import per kanal.

### `GET /sales/ringkasan`

Isi 4 kartu KPI.

| Kartu | Kolom |
| --- | --- |
| Margin Bersih | `margin_bersih.nilai_persen`, perubahan `margin_bersih.perubahan_poin` (poin persen) |
| Rata-rata Nilai per Transaksi | `rata_nilai_transaksi.nilai_rp`, perubahan `rata_nilai_transaksi.perubahan_persen` (%) |
| SKU yang Terjual | `sku_terjual.jumlah` dari `sku_terjual.total_sku_dijual` |
| Porsi Omzet Online | `porsi_omzet_online.nilai_persen`, perubahan `porsi_omzet_online.perubahan_poin` |

```json
{
  "periode": {"mulai": "2026-05", "akhir": "2026-10", "jumlah_bulan": 6, "pembanding_mulai": "2025-11", "pembanding_akhir": "2026-04"},
  "margin_bersih": {"nilai_persen": 30.2, "sebelumnya_persen": 29.53, "perubahan_poin": 0.67},
  "rata_nilai_transaksi": {"nilai_rp": 96875, "sebelumnya_rp": 99025, "perubahan_persen": -2.17},
  "sku_terjual": {"jumlah": 172, "total_sku_dijual": 186},
  "porsi_omzet_online": {"nilai_persen": 16.62, "sebelumnya_persen": 11.25, "perubahan_poin": 5.37}
}
```

Cara hitung:
- Margin bersih = laba bersih ÷ omzet. Laba offline = omzet − qty × HPP (harga beli terakhir); laba online sudah dikurangi HPP, komisi platform, komisi affiliator, biaya program ongkir, dan biaya packing.
- Rata-rata nilai per transaksi = omzet ÷ jumlah transaksi.
- Porsi omzet online = omzet Shopee + Tokopedia + TikTok Shop ÷ omzet total.

### `GET /sales/tren-kanal`

Grafik garis omzet atau unit per bulan per kanal. Toggle Omzet/Unit terjual cukup memilih `omzet` atau `unit` dari data yang sama.

- `total_omzet`, `total_unit`: angka besar di atas grafik.
- `perubahan_omzet_persen`, `perubahan_unit_persen`: badge persen dibanding periode pembanding.
- `kanal_dibuka`: kanal yang mulai berjualan di tengah periode, untuk garis putus-putus penanda.
- `bulanan[].kanal[nama].omzet` bernilai `null` sebelum kanal dibuka dan pada bulan yang belum di-import untuk kanal itu, supaya garisnya tidak jatuh ke 0.

```json
{
  "periode": {"mulai": "2024-11", "akhir": "2025-10", "jumlah_bulan": 12, "pembanding_mulai": "2023-11", "pembanding_akhir": "2024-10"},
  "total_omzet": 1142478227,
  "total_unit": 38229,
  "perubahan_omzet_persen": 20.74,
  "perubahan_unit_persen": 12.4,
  "kanal_dibuka": [
    {"kanal": "Shopee", "bulan_mulai": "2025-02"},
    {"kanal": "Tokopedia", "bulan_mulai": "2025-02"},
    {"kanal": "TikTok Shop", "bulan_mulai": "2025-06"}
  ],
  "bulanan": [
    {
      "bulan": "2024-11",
      "total_omzet": 98424000,
      "total_unit": 3505,
      "kanal": {
        "Offline": {"omzet": 98424000, "unit": 3505},
        "Shopee": {"omzet": null, "unit": null},
        "Tokopedia": {"omzet": null, "unit": null},
        "TikTok Shop": {"omzet": null, "unit": null}
      }
    }
  ]
}
```

### `GET /sales/kanal`

Satu respons untuk dua kartu: donut proporsi kanal dan batang keuntungan bersih per kanal.

```json
{
  "periode": {"...": "..."},
  "kanal": [
    {"kanal": "Offline", "omzet": 1212487500, "unit": 39322, "porsi_omzet_persen": 86.24, "porsi_unit_persen": 89.04, "laba_bersih": 382745097, "margin_bersih_persen": 31.57},
    {"kanal": "Shopee", "omzet": 84782576, "unit": 2091, "porsi_omzet_persen": 6.03, "porsi_unit_persen": 4.73, "laba_bersih": 20032230, "margin_bersih_persen": 23.63}
  ]
}
```

Urutan kanal selalu Offline, Shopee, Tokopedia, TikTok Shop. Kartu keuntungan bisa diurutkan ulang di frontend menurut `margin_bersih_persen`.

### `GET /sales/kategori`

Satu respons untuk dua kartu: donut proporsi omzet per kategori dan batang keuntungan bersih per kategori. Diurutkan dari omzet terbesar.

```json
{
  "periode": {"...": "..."},
  "kategori": [
    {"kategori": "Insektisida", "omzet": 490211243, "unit": 13859, "porsi_omzet_persen": 34.87, "laba_bersih": 150948534, "margin_bersih_persen": 30.79}
  ]
}
```

### `GET /sales/marketplace`

Kartu Performa Marketplace. CTR = klik ÷ impresi, konversi = pesanan ÷ klik.

```json
{
  "periode": {"...": "..."},
  "periode_data_tersedia": {"mulai": "2025-11", "akhir": "2026-10"},
  "keterangan": null,
  "total": {"impresi": 3140826, "klik": 77563, "pesanan": 2948, "ctr_persen": 2.47, "konversi_persen": 3.8},
  "kanal": [
    {"kanal": "Shopee", "impresi": 1360418, "klik": 33110, "pesanan": 1306, "ctr_persen": 2.43, "konversi_persen": 3.94}
  ]
}
```

Data marketplace baru ada mulai **Feb 2025**. `periode_data_tersedia` menunjukkan bulan yang benar-benar terpakai. Jika periode terpilih sama sekali tidak punya data marketplace, `periode_data_tersedia` = `null`, angka berisi 0, dan `keterangan` berisi pesan yang bisa ditampilkan.

### `GET /sales/klik-tinggi-konversi-rendah`

10 produk dengan klik terbanyak yang konversinya di bawah median semua produk pada periode itu. Klik dan pesanan ketiga marketplace dijumlahkan per SKU. Pagination 5 baris per halaman dikerjakan frontend.

```json
{
  "periode": {"...": "..."},
  "periode_data_tersedia": {"mulai": "2025-11", "akhir": "2026-10"},
  "keterangan": null,
  "median_konversi_persen": 3.67,
  "jumlah_produk_dinilai": 70,
  "produk": [
    {"sku": "ETREKKCL", "nama": "E-Trek anti rayap", "klik": 5119, "pesanan": 170, "konversi_persen": 3.32}
  ]
}
```

### `GET /sales/peringkat-produk`

Semua SKU yang dijual (186), diurutkan dari omzet terbesar. Pencarian dan pagination dikerjakan frontend.

- `perubahan_peringkat` = peringkat sebelumnya − peringkat sekarang. Positif = naik (▲), negatif = turun (▼), `null` = tidak ada pembanding atau SKU belum terjual di periode pembanding.
- SKU tanpa penjualan di periode itu ada di bagian paling bawah dengan `peringkat: null` dan `status: "Belum terjual"`.

```json
{
  "periode": {"...": "..."},
  "jumlah_sku_terjual": 177,
  "jumlah_sku_dijual": 186,
  "produk": [
    {"peringkat": 1, "sku": "MKP1", "nama": "MKP Pak Tani", "kategori": "Pupuk", "unit": 1302, "omzet": 89442677, "kontribusi_persen": 6.36, "peringkat_sebelumnya": 2, "perubahan_peringkat": 1, "status": "Terjual"},
    {"peringkat": null, "sku": "EXTRAPCKG", "nama": "extra kardus + bubblewrap", "kategori": "Perlengkapan", "unit": 0, "omzet": 0, "kontribusi_persen": 0.0, "peringkat_sebelumnya": null, "perubahan_peringkat": null, "status": "Belum terjual"}
  ]
}
```

### `GET /sales/export`

Mengunduh file Excel `sales_analytics_<mulai>_<akhir>.xlsx` untuk periode yang dipilih, berisi satu sheet per section: Ringkasan, Tren Kanal, Kanal, Kategori, Marketplace, Klik Tinggi Konversi Rendah, Peringkat Produk.

Di frontend cukup membuka alamatnya, misalnya:

```js
window.location.href = `${API_URL}/sales/export?mulai=${mulai}&akhir=${akhir}`;
```
