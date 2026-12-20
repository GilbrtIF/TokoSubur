# TokoSubur (Subur Online)

## Deskripsi Singkat Proyek

TokoSubur adalah aplikasi web untuk pemilik dan pengelola toko pertanian. Pengguna dapat mencatat transaksi penjualan, memeriksa persediaan per produk, dan melihat kinerja penjualan toko serta marketplace. Data dari berkas impor dapat diperiksa melalui pratinjau sebelum disimpan. Untuk perencanaan persediaan, aplikasi menyediakan prakiraan dan asisten AI yang membantu pengguna meninjau kebutuhan restok.

## Komponen aplikasi

| Komponen | Tanggung jawab | Alamat lokal |
|---|---|---|
| [Web React dan Vite](apps/web/readme.md) | Antarmuka login, dasbor, pengelolaan produk, stok, transaksi, dan laporan. | http://localhost:5173 |
| [API Express](apps/api/readme.md) | Autentikasi JWT, otorisasi, operasi produk dan transaksi, pencatatan pergerakan stok, serta koordinasi impor dan prakiraan. | http://localhost:3000 |
| [Layanan FastAPI](apps/fastapi/README.md) | Normalisasi berkas stok dan metrik marketplace, pengolahan dataset ZIP, analitik penjualan, inferensi model N-HiTS dengan ONNX Runtime, serta asisten AI berbasis pengambilan konteks (RAG). | http://localhost:8000 |
| [PostgreSQL](apps/api/migrations) | Penyimpanan data operasional. Riwayat perubahan struktur basis data terdapat dalam migrasi Express. | Sesuai konfigurasi Express |

Antarmuka web mengakses Express melalui prefiks `/api`. Misalnya, saat pengguna meminta pratinjau impor stok, Express meneruskan berkas ke FastAPI untuk diperiksa dan dinormalisasi. Pengguna dapat meninjau hasilnya sebelum mengonfirmasi impor. Pada alur prakiraan, FastAPI juga menggunakan API Express untuk pertukaran data dengan aplikasi.

**Alamat deployment:** [Aplikasi web](https://tokosubur-web.vercel.app/) · [API Express](https://tokosubur-api-production.up.railway.app/) · [Layanan FastAPI](https://tokosubur-fastapi.up.railway.app/).

## Petunjuk Setup Environment

Contoh berikut menggunakan PowerShell. Siapkan Git, Node.js 24 dan npm, Python 3.11 (versi pada Dockerfile FastAPI), serta PostgreSQL untuk pengembangan. Ambil repositori dengan `git clone https://github.com/GilbrtIF/TokoSubur.git` jika belum tersedia, kemudian jalankan perintah dari direktori akar proyek. PostgreSQL dapat berjalan di komputer sendiri atau pada server yang dapat dijangkau Express.

### 1. Siapkan konfigurasi

Jalankan dari akar repositori. Perintah ini membuat konfigurasi layanan yang belum memiliki berkas `.env`.

```powershell
foreach ($service in 'apps/web', 'apps/api', 'apps/fastapi') {
    if (!(Test-Path "$service/.env")) {
        Copy-Item "$service/.env.example" "$service/.env"
    }
}
```

| Berkas konfigurasi | Nilai yang perlu disesuaikan |
|---|---|
| [Web](apps/web/.env.example) | Isi `VITE_API_URL=http://localhost:3000/api`. Nilai ini digunakan oleh browser. |
| [Express](apps/api/.env.example) | Arahkan `DATABASE_URL` ke PostgreSQL dengan akun aplikasi dan `MIGRATION_DATABASE_URL` ke basis data yang sama dengan akun pemilik migrasi. Sesuaikan `DB_SSL` dengan server dan buat nilai rahasia untuk `JWT_SECRET`. Arahkan `ML_SERVICE_URL` dan `DATA_PROCESSING_SERVICE_URL` ke `http://localhost:8000`. |
| [FastAPI](apps/fastapi/.env.example) | Isi `BACKEND_API_URL=http://localhost:3000` dan `MODEL_DIR=artifacts`. Jika analitik membaca PostgreSQL secara langsung, isi `DATABASE_URL`. Samakan `DATA_PROCESSING_API_KEY` dengan `DATA_PROCESSING_SERVICE_API_KEY` di Express. Samakan juga `SERVICE_API_KEY` di kedua layanan. Untuk memakai penyedia AI eksternal, isi kunci penyedia yang dipilih pada FastAPI. |

Panduan Express memuat langkah pembuatan database, role, dan pemberian hak akses. Pastikan kedua URL PostgreSQL menunjuk ke database pengembangan yang dimaksud sebelum menjalankan migrasi. [Panduan basis data](apps/api/readme.md)

### 2. Pasang dependensi dan migrasikan database

Jalankan migrasi setelah database dan kedua akun PostgreSQL pada konfigurasi Express siap. `MIGRATION_DATABASE_URL` memerlukan hak untuk membuat dan mengubah objek database. `DATABASE_URL` digunakan saat aplikasi berjalan. [Panduan role PostgreSQL](apps/api/readme.md)

```powershell
cd apps/api
npm ci
npm run migrate -- up
cd ../..
```

Pasang dependensi FastAPI dan frontend.

```powershell
cd apps/fastapi
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
cd ../web
npm ci
cd ../..
```

## Tautan dan Cara Memuat Model ML

Model prakiraan permintaan N-HiTS tersedia sebagai [berkas `nhits.onnx` untuk diunduh](https://github.com/GilbrtIF/TokoSubur/raw/refs/heads/main/apps/fastapi/artifacts/nhits.onnx). Repositori juga menyertakan [konfigurasi model](apps/fastapi/artifacts/onnx_model_config.json) dan [manifest model](apps/fastapi/artifacts/MODEL_MANIFEST.json). Ketiganya tersedia di `apps/fastapi/artifacts/` setelah repositori di-clone. Jika model diunduh terpisah, simpan sebagai `apps/fastapi/artifacts/nhits.onnx` bersama berkas konfigurasinya.

FastAPI membaca `MODEL_DIR=artifacts` dari `.env` dan memuat model melalui ONNX Runtime saat layanan dimulai. Buka `http://localhost:8000/health` lalu periksa nilai `forecast_model.loaded`. Agar angka prediksi muncul pada dashboard, hasil inferensi perlu disinkronkan melalui API ke PostgreSQL. [Pemuatan model](apps/fastapi/app/forecast/service.py), [pemeriksaan kesehatan](apps/fastapi/app/main.py)

## Cara Menjalankan Aplikasi

Buka tiga terminal PowerShell dari akar repositori.

**Terminal 1 - Express**

```powershell
cd apps/api
npm run dev
```

**Terminal 2 - FastAPI**

```powershell
cd apps/fastapi
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```

**Terminal 3 - Web**

```powershell
cd apps/web
npm run dev
```

Buka alamat yang ditampilkan Vite dan masuk menggunakan akun pada database pengembangan. Untuk memeriksa layanan secara terpisah, buka [root Express](http://localhost:3000/), [kesiapan pemrosesan data](http://localhost:8000/ready), atau [dokumentasi interaktif FastAPI](http://localhost:8000/docs).

## Pengujian

Di folder `apps/web`, jalankan `npm run lint` dan `npm run build` untuk memeriksa frontend. Di folder `apps/api`, jalankan `npm test` untuk menjalankan suite Node.js.

Untuk pengujian manual, impor pasangan collection dan environment **Local** atau **Deployed** dari folder Postman. Pilih environment yang sesuai, lalu jalankan `POST /api/authentications` terlebih dahulu agar token disimpan untuk request berikutnya. Untuk impor berkas, pilih ulang fixture pada tab **Body** jika lokasi berkas berubah. Pengujian tulis dilewati selama `allowWrites=false`. Panduan Postman menjelaskan request yang memerlukan `internalApiKey` atau `serviceKey`. [Koleksi, environment, dan petunjuk Postman](apps/api/postman/README.md)

Laporan black-box tanggal 17 Desember 2026 mencatat **82 dari 153 kasus lulus**, 42 terhalang, dan 29 belum diuji. Dari kasus yang lulus, 78 menguji API lokal dan 4 menguji antarmuka web deployment. Cakupannya meliputi login, pembacaan data, pratinjau impor, prakiraan, dan filter periode dasbor. Angka tersebut merangkum uji fungsional pada lingkungan yang tercantum. [Laporan dan rincian hasil pengujian](outputs/01a27d64-10c2-7080-92cb-49a4cad0b888/blackbox_report.md)

## Dokumentasi proyek

- [Arsitektur aplikasi dan koneksi antarlayanan](docs/ARSITEKTUR_APLIKASI_TERKINI.md)
- [ERD per kelompok tabel](docs/ERD_PER_KELOMPOK.md)
- [Bukti implementasi React, custom hook, global state, CRUD, dan integrasi FastAPI](docs/BUKTI_IMPLEMENTASI_TOKOSUBUR.md)
