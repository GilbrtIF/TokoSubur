# Toko Subur – Unified FastAPI Service (`apps/fastapi`)

Satu-satunya layanan **Python + FastAPI** untuk seluruh ekosistem AI, Machine Learning, Data Wrangling, dan Sales Analytics pada **Toko Subur (SuburOnline)**. Berjalan pada **1 port (`8000`)** dan cukup di-deploy ke **1 container / 1 hosting service** (misalnya 1 service di Railway).

---

## 1. Empat Fitur Utama di Dalam `apps/fastapi`

| Fitur | Folder | Prefix Endpoint | Fungsi Utama |
| :--- | :--- | :--- | :--- |
| **1. Forecasting Stok (`N-HiTS ONNX`)** | `app/forecast/` | `/api/forecasts/*` | Inferensi prediksi stok 186 SKU menggunakan `nhits.onnx` (CPU ONNX Runtime) & sinkronisasi otomatis ke PostgreSQL via Backend Express. |
| **2. AI Chat & RAG Restok** | `app/ai_chat/` | `/api/ai/*` | Chatbot asisten toko pertanian & mesin RAG rekomendasi restok (OpenRouter Nemotron / Google Gemini + validator anti-halusinasi & fallback lokal). |
| **3. Sales Analytics Engine** | `app/analytics/` | `/sales/*` | Kalkulasi analitik penjualan, margin laba bersih online/offline, metrik konversi marketplace, dan pencarian produk TF-IDF di peringkat produk. |
| **4. Data Processing & Import Wrangling** | `app/data_processing/` | `/api/v1/processing/*`, `/api/v1/stock-imports/*`, `/api/v1/marketplace-metrics/*`, `/ready` | Pipeline *data wrangling* arsip ZIP dataset lengkap (17 tabel), preview normalisasi Import Stok (3 sheet), dan preview Import Metrik Marketplace. |

---

## 2. Struktur Folder

```text
apps/fastapi/
├── artifacts/                      # Model nhits.onnx, snapshot RAG, konfigurasi ONNX, & metrik evaluasi
├── app/
│   ├── main.py                     # Entry point utama FastAPI (menggabungkan 4 fitur di port 8000)
│   ├── __main__.py                 # Menjalankan server via `python -m app`
│   ├── config.py                   # Satu-satunya file konfigurasi terpadu untuk seluruh 4 fitur
│   ├── forecast/                   # Fitur 1: router.py, schemas.py, service.py, backend_client.py
│   ├── ai_chat/                    # Fitur 2: router.py, schemas.py, llm_service.py, rag_service.py
│   ├── analytics/                  # Fitur 3: router.py, hitung.py, pencarian.py, sumber_data.py
│   └── data_processing/            # Fitur 4: router.py, schemas.py, exceptions.py, parsing.py, readers/, services/, pipelines/
├── tests/                          # Unit, API, & RAG regression tests terpadu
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
- **Swagger UI (Seluruh Endpoint 4 Fitur):** `http://localhost:8000/docs`

---

## 4. Konfigurasi Koneksi di Backend Express (`apps/api/.env`) & Hosting

Karena seluruh layanan Python menyatu di `apps/fastapi` (`port 8000`), cukup arahkan **kedua URL service** di `apps/api/.env` ke URL FastAPI yang sama:

```env
ML_SERVICE_URL=http://localhost:8000
DATA_PROCESSING_SERVICE_URL=http://localhost:8000
```
*(Saat deploy ke Railway, cukup deploy 3 layanan saja: **`apps/web`**, **`apps/api`**, dan **`apps/fastapi`**, lalu isi `ML_SERVICE_URL` serta `DATA_PROCESSING_SERVICE_URL` di Railway `api` dengan URL domain publik/internal milik `apps/fastapi`.)*
