# Panduan Deploy Toko Subur (SuburOnline) ke Railway

Dokumen ini berisi panduan lengkap langkah demi langkah untuk men-deploy monorepo **TokoSubur** ke **Railway**, termasuk pengaturan **Root Directory**, **Build/Start Command**, **Environment Variables**, serta checklist verifikasi setelah deploy.

---

## 1. Gambaran Arsitektur Deploy (2 Bagian Utama)

Di dalam repository `TokoSubur`, seluruh aplikasi terbagi menjadi **2 bagian besar**:

1. **Bagian 1 — FastAPI Khusus (`apps/fastapi`)** *(Python 3.11 + Dockerfile)*
   Menangani seluruh beban AI, Machine Learning, dan olah data dalam **1 service / 1 port**:
   - Forecasting Stok N-HiTS (`nhits.onnx` via ONNX Runtime) → `/api/forecasts/*`
   - AI Agents & RAG Restok (NVIDIA Nemotron via OpenRouter / Gemini) → `/api/ai/*`
   - Sales Analytics & Keuntungan Bersih → `/sales/*`
   - Data Processing, Preview Import Stok, & Import Metrik Marketplace → `/api/v1/*`, `/ready`
2. **Bagian 2 — Web Aplikasi (`apps/web` + `apps/api`)** *(Node.js)*
   - **`apps/api`** (Express + Node.js): gerbang API utama, autentikasi JWT, transaksi PostgreSQL/Supabase, dan penghubung (*proxy*) ke FastAPI.
   - **`apps/web`** (React + Vite): antarmuka pengguna (*Single Page Application*).

> **Penting sebelum mulai:** Karena `apps/web` (React) dan `apps/api` (Express) saat ini berjalan sebagai dua aplikasi terpisah:
> - **Opsi A (Langsung jalan tanpa ubah kode):** buat **3 service** di 1 project Railway → `fastapi` (`apps/fastapi`), `api` (`apps/api`), dan `web` (`apps/web`).
> - **Opsi B (Tepat 2 service di Railway):** gabungkan build `apps/web/dist` agar disajikan langsung oleh Express (`apps/api`) sebagai 1 service `web-api`, ditambah 1 service `fastapi`. Lihat bagian [Opsi B](#opsi-b-gabung-appsweb--appsapi-menjadi-1-service-total-2-service-railway) di bawah.

---

## 2. Catatan Penting (Wajib Dicek Sebelum Deploy)

Sebelum klik **Deploy** di Railway, perhatikan 3 hal teknis berikut pada kondisi kode saat ini:

1. **Sertifikat SSL PostgreSQL (`supabase-root-ca.crt`)**
   File `apps/api/certs/supabase-root-ca.crt` masuk `.gitignore` sehingga tidak ikut ter-push ke GitHub. Pada `apps/api/src/config/db.js`, jika `DB_SSL=true`, server akan mencari file fisik tersebut dan gagal menyala bila file tidak ada.
   - **Solusi cepat di Railway:** set `DB_SSL=false` dan tambahkan `?sslmode=require` di ujung `DATABASE_URL` (atau sesuaikan `db.js` agar membaca isi sertifikat dari env variable `DB_SSL_CA_BASE64`).
2. **Dependensi `@tailwindcss/vite` di `apps/web`**
   Saat ini `@tailwindcss/vite` terdaftar di `package.json` **root** (`TokoSubur/package.json`), belum di `apps/web/package.json`. Jika *Root Directory* Railway diset langsung ke `apps/web`, `vite build` dapat gagal mencari `@tailwindcss/vite`.
   - **Solusi:** pastikan `@tailwindcss/vite` dan `tailwindcss` masuk ke `devDependencies` di `apps/web/package.json` (atau jalankan build dari root repo).
3. **Urutan Deploy**
   Deploy **FastAPI terlebih dahulu**, lalu **Backend Express (`apps/api`)**, terakhir **Frontend (`apps/web`)** agar masing-masing URL domain publik Railway bisa langsung saling diisikan ke Environment Variables.

---

## 3. Langkah Deploy Bagian 1: FastAPI Khusus (`apps/fastapi`)

1. Buka [Railway Dashboard](https://railway.app/) → klik **New Project** → **Deploy from GitHub repo** → pilih repository `TokoSubur`.
2. Klik service yang baru dibuat → buka tab **Settings**:
   - **Service Name**: `tokosubur-fastapi`
   - **Root Directory**: `apps/fastapi`
   - **Builder**: `Dockerfile` *(otomatis terdeteksi dari `apps/fastapi/Dockerfile`)*
   - **Start Command**: *(biarkan kosong — sudah diatur di `Dockerfile`: `uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}`)*
   - **Healthcheck Path**: `/health`
   - **Watch Paths** *(opsional)*: `apps/fastapi/**`
3. Buka tab **Networking** → klik **Generate Domain** untuk mendapatkan URL publik (contoh: `https://tokosubur-fastapi-production.up.railway.app`).
   *(Catatan: Anda juga bisa memakai **Private Networking** internal Railway, mis. `http://tokosubur-fastapi.railway.internal:8000`, untuk koneksi Express → FastAPI agar lebih cepat dan bebas biaya egress).*
4. Buka tab **Variables** → tambahkan variabel berikut:

| Variable | Contoh / Nilai | Keterangan |
| :--- | :--- | :--- |
| `ENVIRONMENT` | `production` | Mode runtime FastAPI |
| `LOG_LEVEL` | `INFO` | Level log server |
| `MODEL_DIR` | `artifacts` | Folder `nhits.onnx` & `rag_forecast_snapshot.json` |
| `BACKEND_API_URL` | `https://<domain-api>.up.railway.app` | Diisi setelah Service `api` selesai deploy (untuk `/api/forecasts/sync`) |
| `BACKEND_TIMEOUT_SECONDS` | `30` | Timeout komunikasi ke Express |
| `FORECAST_BATCH_SIZE` | `3500` | Ukuran batch insert prediksi |
| `SERVICE_API_KEY` | `<acak-minimal-32-karakter>` | **WAJIB SAMA** dengan `SERVICE_API_KEY` di `apps/api` |
| `OPENROUTER_API_KEY` | `sk-or-v1-...` | API key OpenRouter agar **AI Subur Online** (NVIDIA Nemotron) aktif |
| `OPENROUTER_MODEL` | `nvidia/nemotron-3-ultra-550b-a55b:free` | Model LLM default RAG |
| `GEMINI_API_KEY` | *(opsional, boleh kosong)* | Fallback provider Gemini bila OpenRouter kosong |
| `GEMINI_MODEL` | `gemini-2.5-flash` | Model Gemini cadangan |
| `AI_FALLBACK_WHEN_NO_KEY` | `true` | Tetap menjawab lokal terverifikasi jika LLM sedang gangguan |
| `RAG_CACHE_TTL_SECONDS` | `60` | Durasi cache katalog RAG dari PostgreSQL |
| `DATA_PROCESSING_API_KEY` | `<acak-minimal-32-karakter>` | **WAJIB SAMA** dengan `DATA_PROCESSING_SERVICE_API_KEY` di `apps/api` |
| `DATA_PROCESSING_WORK_DIR` | `.data-processing-work` | Direktori sementara proses ZIP/Excel |
| `UPLOAD_MAX_BYTES` | `52428800` | Maksimum upload 50 MB |
| `ARCHIVE_MAX_UNCOMPRESSED_BYTES` | `314572800` | Maksimum ekstraksi ZIP 300 MB |
| `ARCHIVE_MAX_FILES` | `500` | Maksimum jumlah file dalam ZIP |
| `RUN_RETENTION_HOURS` | `12` | Retensi file hasil processing |
| `DATABASE_URL` | `postgresql://USER:PASS@HOST:5432/postgres` | Koneksi PostgreSQL Supabase (untuk RAG live & Sales Analytics) |
| `ANALYTICS_REQUIRE_KEY` | `false` | Set `true` jika `/sales/*` wajib menyertakan `X-Service-Key` |

> **Catatan `PORT`:** Jangan menimpa variabel `PORT` secara manual di Railway kecuali diperlukan—Railway menyuntikkan `PORT` secara otomatis dan `Dockerfile` sudah memakai `${PORT:-8000}`.

---

## 4. Langkah Deploy Bagian 2: Web (`apps/api` & `apps/web`)

### Opsi A — Pisah Service `api` dan `web` di 1 Project Railway *(Direkomendasikan)*

#### 4.1. Service Backend Express (`apps/api`)
1. Di project Railway yang sama, klik **+ Create** → **GitHub Repo** → pilih `TokoSubur`.
2. Buka tab **Settings**:
   - **Service Name**: `tokosubur-api`
   - **Root Directory**: `apps/api`
   - **Build Command**: `npm install`
   - **Start Command**: `npm start` *(menjalankan `node src/server.js`)*
   - **Healthcheck Path**: `/`
   - **Watch Paths** *(opsional)*: `apps/api/**`
3. Buka tab **Networking** → klik **Generate Domain** (contoh: `https://tokosubur-api-production.up.railway.app`).
4. Buka tab **Variables** → isi variabel berikut:

| Variable | Contoh / Nilai | Keterangan |
| :--- | :--- | :--- |
| `NODE_ENV` | `production` | Mode Express production |
| `DATABASE_URL` | `postgresql://USER:PASS@HOST:5432/postgres?sslmode=require` | Connection string Supabase Pooler |
| `MIGRATION_DATABASE_URL` | `postgresql://USER:PASS@HOST:5432/postgres?sslmode=require` | Untuk menjalankan migrasi database |
| `DB_SSL` | `false` | Gunakan `false` di Railway jika `certs/supabase-root-ca.crt` tidak di-commit (SSL ditangani via `sslmode=require`) |
| `DB_POOL_MAX` | `5` | Jumlah maksimum koneksi pool PostgreSQL |
| `JWT_SECRET` | `<string-acak-panjang-minimal-64-karakter>` | Kunci penandatanganan token login |
| `JWT_EXPIRES_IN` | `1d` | Masa berlaku sesi login |
| `ML_SERVICE_URL` | `https://<domain-fastapi>.up.railway.app` | URL Service FastAPI (tanpa `/` di akhir) |
| `ML_SERVICE_TIMEOUT_MS` | `30000` | Timeout panggilan ke FastAPI (30 detik) |
| `SERVICE_API_KEY` | `<harus-sama-dengan-fastapi>` | Kunci autentikasi Express ↔ FastAPI |
| `DATA_PROCESSING_SERVICE_URL` | `https://<domain-fastapi>.up.railway.app` | Arahkan ke URL Service FastAPI yang sama |
| `DATA_PROCESSING_SERVICE_API_KEY` | `<harus-sama-dengan-DATA_PROCESSING_API_KEY-fastapi>` | Kunci autentikasi endpoint `/api/v1/*` |
| `DATA_PROCESSING_TIMEOUT_MS` | `300000` | Timeout proses file besar (5 menit) |
| `DATA_PROCESSING_UPLOAD_MAX_BYTES` | `52428800` | Batas upload 50 MB |
| `SUPABASE_URL` | `https://<project-ref>.supabase.co` | URL project Supabase (untuk storage artefak) |
| `SUPABASE_SERVICE_ROLE_KEY` | `eyJhbGci...` | Service role key Supabase |
| `DATA_PROCESSING_STORAGE_BUCKET` | `data-processing-artifacts` | Nama bucket Supabase Storage |

#### 4.2. Service Frontend React (`apps/web`)
1. Klik **+ Create** → **GitHub Repo** → pilih `TokoSubur`.
2. Buka tab **Settings**:
   - **Service Name**: `tokosubur-web`
   - **Root Directory**: `/` *(biarkan root jika `@tailwindcss/vite` masih di `package.json` root)* **ATAU** `apps/web` *(jika `@tailwindcss/vite` sudah dipindah ke `apps/web/package.json`)*
   - **Build Command**:
     - Jika Root Directory `/`: `npm install && npm --prefix apps/web install && npm --prefix apps/web run build`
     - Jika Root Directory `apps/web`: `npm install && npm run build`
   - **Start Command**:
     - Jika Root Directory `/`: `npx serve -s apps/web/dist -l $PORT`
     - Jika Root Directory `apps/web`: `npx serve -s dist -l $PORT`
     *(Flag `-s` sangat penting agar halaman SPA seperti `/dashboard`, `/inventory`, `/analytics`, `/ai-agents` tidak error **404** saat browser di-refresh!)*
3. Buka tab **Variables** → tambahkan variabel berikut (**wajib diisi sebelum build** karena Vite menyuntikkan `VITE_*` pada saat *build time*):

| Variable | Contoh / Nilai | Keterangan |
| :--- | :--- | :--- |
| `VITE_API_URL` | `https://<domain-api>.up.railway.app/api` | URL publik Service `tokosubur-api` **diakhiri `/api`** |

4. Buka tab **Networking** → klik **Generate Domain** untuk mendapatkan URL utama website (contoh: `https://tokosubur-web-production.up.railway.app`).

---

### Opsi B — Gabung `apps/web` + `apps/api` Menjadi 1 Service *(Total 2 Service Railway)*

Jika Anda benar-benar ingin **hanya 2 service di Railway** (`tokosubur-web` + `tokosubur-fastapi`) agar hemat resource:
1. Tambahkan penyajian file statis `apps/web/dist` di `apps/api/src/app.js` (setelah seluruh route `/api/*` dan sebelum `notFoundHandler`), sehingga Express melayani Frontend React sekaligus Backend API di domain yang sama.
2. Pada Railway Service `tokosubur-web`:
   - **Root Directory**: `/` *(root monorepo)*
   - **Build Command**: `npm install && npm --prefix apps/web install && npm --prefix apps/api install && npm --prefix apps/web run build`
   - **Start Command**: `npm --prefix apps/api start`
   - **Variables**: seluruh variable dari `apps/api` di atas **ditambah** `VITE_API_URL=/api`.

---

## 5. Sinkronisasi Balik URL & Migrasi Database

1. Setelah Service `tokosubur-api` mendapatkan domain publiknya, kembali ke **Variables** milik `tokosubur-fastapi` dan pastikan:
   ```env
   BACKEND_API_URL=https://<domain-api>.up.railway.app
   ```
   Lalu klik **Redeploy** pada `tokosubur-fastapi`.
2. Jika database Supabase belum memiliki tabel/view terbaru, jalankan migrasi sekali saja dari lokal (atau Railway CLI):
   ```bash
   cd apps/api
   npm run migrate up
   ```

---

## 6. Checklist Verifikasi Setelah Deploy

Pastikan seluruh pemeriksaan berikut berhasil:

1. **FastAPI Health & Docs**
   - Buka `https://<domain-fastapi>.up.railway.app/health` → pastikan `"status": "ok"`, `"forecast_model.loaded": true`, dan `"ai_agent.rag_ready": true`.
   - Buka `https://<domain-fastapi>.up.railway.app/docs` → pastikan seluruh 25 endpoint muncul.
2. **Express API Health**
   - Buka `https://<domain-api>.up.railway.app/` → muncul `{"message": "API Toko Subur berjalan"}`.
3. **Frontend & Alur Fitur Utama**
   - Buka `https://<domain-web>.up.railway.app/login` → login memakai akun valid.
   - **Dashboard**: KPI omzet, grafik tren, dan kartu **Kondisi Stok Terkini** tampil (bukan `0%`).
   - **Sales Analytics**: kartu **Keuntungan Bersih per Kanal** dan **Keuntungan Bersih per Kategori** menampilkan data dari FastAPI.
   - **AI Agents**: badge menampilkan **`AI Subur Online`** (jika `OPENROUTER_API_KEY` valid) dan mampu menjawab pertanyaan restok SKU.
   - **Refresh Browser**: tekan `F5` di `/dashboard` atau `/ai-agents` → halaman tetap terbuka (tidak `404`).

---

## 7. Troubleshooting Umum di Railway

| Gejala | Penyebab | Solusi |
| :--- | :--- | :--- |
| `Cannot find package '@tailwindcss/vite'` saat build web | Root Directory diset ke `apps/web`, sedangkan `@tailwindcss/vite` hanya ada di root `package.json` | Gunakan Root Directory `/` dengan command di Opsi A, atau tambahkan `@tailwindcss/vite` ke `apps/web/package.json` |
| `PostgreSQL CA certificate tidak ditemukan` saat start API | `DB_SSL=true` sementara `certs/supabase-root-ca.crt` di-ignore Git | Set `DB_SSL=false` dan gunakan `?sslmode=require` di `DATABASE_URL` |
| Halaman `/dashboard` menjadi `404 Not Found` saat di-refresh | Web server tidak memakai mode SPA fallback | Gunakan `npx serve -s dist -l $PORT` (wajib ada flag `-s`) |
| `AI Subur Offline` padahal API key sudah diisi | `OPENROUTER_API_KEY` kosong, salah, atau FastAPI belum di-redeploy | Periksa `OPENROUTER_API_KEY` di Railway `tokosubur-fastapi` lalu **Redeploy** |
| Login atau fetch data mengarah ke `localhost:3000` | `VITE_API_URL` diisi **setelah** proses build selesai | Pastikan `VITE_API_URL` sudah ada di Variables lalu klik **Redeploy** agar Vite me-rebuild bundle |
