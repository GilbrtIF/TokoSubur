# Toko Subur – Unified FastAPI Service (`apps/fastapi`)

Satu-satunya layanan **Python + FastAPI** untuk seluruh ekosistem AI, Machine Learning, Data Wrangling, dan Sales Analytics pada **Toko Subur (SuburOnline)**. Berjalan pada **1 port (`8000`)** dan cukup di-deploy ke **1 container / 1 hosting service** (misalnya 1 service di Railway).

---

## 1. Empat Modul di Dalam `apps/fastapi`

| Modul | Prefix Endpoint | Fungsi Utama |
| :--- | :--- | :--- |
| **1. Forecasting Stok (`N-HiTS ONNX`)** | `/api/forecasts/*` | Inferensi prediksi stok 186 SKU menggunakan `nhits.onnx` (CPU ONNX Runtime) & sinkronisasi otomatis ke PostgreSQL via Backend Express. |
| **2. AI Business Assistant (`Gemini`)** | `/api/ai/*` | Chatbot asisten toko pertanian berbasis Google Gemini API (dengan fallback konteks bisnis lokal). |
| **3. Data Processing, Import Stok & Import Metrik** | `/api/v1/processing/*`, `/api/v1/stock-imports/*`, `/api/v1/marketplace-metrics/*` | Pipeline *data wrangling* arsip ZIP dataset lengkap (17 tabel), preview normalisasi file Import Stok, dan preview file Import Metrik Marketplace (`.csv`/`.xlsx`/`.xls`). |
| **4. Sales Analytics Engine** | `/sales/*` | Kalkulasi analitik penjualan, margin laba bersih online/offline, metrik konversi marketplace, dan pencarian produk TF-IDF di peringkat produk. |

---

## 2. Struktur Folder

```text
apps/fastapi/
├── artifacts/                      # Model nhits.onnx, onnx_model_config.json, fixture, & metrik evaluasi
├── app/
│   ├── main.py                     # Entry point utama FastAPI (menggabungkan 4 modul di port 8000)
│   ├── __main__.py                 # Menjalankan server via `python -m app`
│   ├── config.py                   # Konfigurasi Forecasting & AI Chat
│   ├── api/                        # Router /api/forecasts/* & /api/ai/*
│   ├── models/                     # Skema Pydantic Forecasting & AI Chat
│   ├── services/                   # Engine ONNX Runtime, klien Backend Express, & Gemini LLM
│   ├── data_processing/            # Engine Data Wrangling ZIP, Import Stok & Import Metrik Preview (/api/v1/*)
│   └── analytics/                  # Engine Sales Analytics (/sales/*)
├── tests/                          # Unit & API tests terpadu
├── Dockerfile                      # 1 Dockerfile siap deploy ke Railway / Cloud Run
├── requirements.txt                # Seluruh dependencies Python dalam 1 tempat
├── .env.example                    # Template environment variables
└── README.md
```

---

## 3. Cara Menjalankan di Lokal (Windows PowerShell)

```powershell
cd c:\UNESA\ASAH\Capstone\TokoSubur\apps\fastapi

# Jika .venv belum dibuat:
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
Copy-Item .env.example .env

# Jalankan server FastAPI terpadu di port 8000:
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```

- **Health Check:** `http://localhost:8000/` dan `http://localhost:8000/health`
- **Readiness Data Processing:** `http://localhost:8000/ready`
- **Swagger UI (Seluruh Endpoint 4 Modul):** `http://localhost:8000/docs`

---

## 4. Konfigurasi Koneksi di Backend Express (`apps/api/.env`) & Hosting

Karena seluruh layanan Python kini menyatu di `apps/fastapi` (`port 8000`), cukup arahkan **kedua URL service** di `apps/api/.env` ke URL FastAPI yang sama:

```env
ML_SERVICE_URL=http://localhost:8000
DATA_PROCESSING_SERVICE_URL=http://localhost:8000
```
*(Saat deploy ke Railway, cukup deploy 3 layanan saja: **`apps/web`**, **`apps/api`**, dan **`apps/fastapi`**, lalu isi `ML_SERVICE_URL` serta `DATA_PROCESSING_SERVICE_URL` di Railway `api` dengan URL domain publik/internal milik `apps/fastapi`.)*

How to run?
cd c:\UNESA\ASAH\Capstone\TokoSubur\apps\api
npm run dev

cd c:\UNESA\ASAH\Capstone\TokoSubur\apps\fastapi
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000

cd c:\UNESA\ASAH\Capstone\TokoSubur\apps\web
npm run dev