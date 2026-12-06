# Toko Subur – AI & ML Service (Python + FastAPI + ONNX Runtime)

Layanan microservice Python berbasis **FastAPI** untuk:
1. **Forecasting Rekomendasi Stok (`N-HiTS` via `ONNX Runtime`)** — memprediksi permintaan harian/bulanan untuk 186 SKU produk pertanian dan menyinkronkannya ke database PostgreSQL melalui Backend Express (`apps/api`).
2. **AI Business Assistant (`Google Gemini API`)** — menjawab pertanyaan pemilik toko terkait stok kritis, rekomendasi restok, dan analisis penjualan berdasarkan konteks bisnis terkini dari Backend.

---

## 1. Struktur Direktori & Pembagian Area Tim

```text
apps/ml-service/
├── artifacts/                      # [Git-ignored] Tempat file model & evaluasi
│   ├── .gitkeep
│   ├── nhits.onnx                  # Model N-HiTS terkompilasi ONNX (CPU)
│   ├── onnx_model_config.json      # Konfigurasi fitur kalender & daftar 186 SKU
│   ├── onnx_test_fixture.json      # Fixture regresi akurasi numerik vs PyTorch
│   ├── MODEL_MANIFEST.json         # Metadata rentang training model
│   ├── metrik_test_bulanan.csv     # Metrik evaluasi WAPE, RMSE, MAE
│   └── split_evaluasi.json         # Pembagian periode train/val/test
├── app/
│   ├── api/
│   │   ├── forecast.py             # [AE - Kukuh] Router endpoint /api/forecasts/*
│   │   └── chat.py                 # [AE - Jauza] Router endpoint /api/ai/*
│   ├── models/
│   │   ├── forecast_schema.py      # [AE - Kukuh] Skema Pydantic request/response prediksi
│   │   └── chat_schema.py          # [AE - Jauza] Skema Pydantic request/response chat
│   ├── services/
│   │   ├── forecast_service.py     # [AE - Kukuh] Engine inferensi ONNX & rolling forecast
│   │   ├── backend_client.py       # [AE - Kukuh] Klien HTTP X-Service-Key ke apps/api
│   │   └── llm_service.py          # [AE - Jauza] Integrasi Gemini API & fallback lokal
│   ├── evaluation/                 # [DS - Zuyyina] Skrip evaluasi model
│   ├── config.py                   # Konfigurasi terpusat pembaca .env
│   └── main.py                     # Entry point FastAPI & health check
├── .env.example                    # Template variabel environment
├── requirements.txt                # Daftar package Python ringan (tanpa PyTorch berat)
└── readme.md
```

---

## 2. Instalasi & Konfigurasi Lokal (Windows)

Buka terminal di dalam folder `apps/ml-service`:

```powershell
# 1. Buat virtual environment (disarankan Python 3.11 - 3.13)
python -m venv venv

# 2. Aktifkan virtual environment
.\venv\Scripts\activate

# 3. Install seluruh dependencies
pip install -r requirements.txt

# 4. Salin template .env
Copy-Item .env.example .env
```

Pastikan variabel berikut di `apps/ml-service/.env` selaras dengan `apps/api/.env`:
- `BACKEND_API_URL=http://localhost:3000`
- `SERVICE_API_KEY=<sama persis dengan SERVICE_API_KEY di apps/api/.env>`
- `GEMINI_API_KEY=<isi API key Google AI Studio jika ingin mengaktifkan LLM penuh>`

Pastikan berkas `nhits.onnx` dan `onnx_model_config.json` sudah berada di folder `apps/ml-service/artifacts/`.

---

## 3. Menjalankan Server

Pastikan `(venv)` sudah aktif di dalam `apps/ml-service`, lalu jalankan:

```powershell
python -m uvicorn app.main:app --reload --port 8000
```

Buka dokumentasi interaktif **Swagger UI** di browser:
- Swagger UI: `http://localhost:8000/docs`
- ReDoc: `http://localhost:8000/redoc`

---

## 4. Daftar Lengkap Endpoint API (`apps/ml-service`)

### A. Health Check
| Method | Path | Pemanggil | Keterangan |
| :--- | :--- | :--- | :--- |
| `GET` | `/` | Backend (`mlServiceClient.health`) / Dev | Cek status server aktif, status model ONNX, dan konfigurasi AI. |
| `GET` | `/health` | Dev / Monitoring | Detail status path model ONNX, koneksi Backend, dan provider LLM. |

### B. Forecasting & Sinkronisasi Stok (`N-HiTS ONNX`)
| Method | Path | Pemanggil | Keterangan |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/forecasts/model-info` | Dev / Admin | Menampilkan metadata `nhits.onnx`, verifikasi SHA-256, jumlah SKU (186), serta metrik evaluasi (`wape`, `rmse`, `mae`). |
| `POST` | `/api/forecasts/verify` | QA / Testing | Menjalankan uji regresi numerik `nhits.onnx` terhadap `onnx_test_fixture.json` untuk memastikan hasil identik dengan PyTorch. |
| `POST` | `/api/forecasts/predict` | Dev / Integrasi | Inferensi langsung via payload JSON (`records`, `cutoff`, `rolling_months`, `skus`, `current_stock`). |
| `POST` | `/api/forecasts/predict-csv` | Swagger UI / Demo | Inferensi langsung dengan upload file `.csv` (`multipart/form-data`), tanpa perlu database PostgreSQL menyala. |
| `POST` | `/api/forecasts/sync` | Admin / Cron / Pipeline | **Pipeline Utama ke Backend:** menarik CSV dari `GET /api/forecasts/training-dataset`, menjalankan *rolling forecast* N-HiTS hingga melewati `CURRENT_DATE + 35 hari`, mengirim batch prediksi (`<= 3.500` baris/request) ke `POST /api/forecasts/runs` & `/items`, lalu mengaktifkan model via `PUT /api/forecasts/models/{runId}/activate`. |

### C. AI Business Assistant (`Chat`)
| Method | Path | Pemanggil | Keterangan |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/ai/health` | Dev | Menampilkan status kesiapan API key Gemini dan mode fallback. |
| `POST` | `/api/ai/chat` | Backend (`POST /api/ai/chat`) | Menerima `{ message, history, user, context }` dari Express Backend dan mengembalikan `{ reply, sources, model }`. |

---

## 5. Contoh Alur Sinkronisasi Prediksi ke Database Backend

Setelah server PostgreSQL, `apps/api` (`port 3000`), dan `apps/ml-service` (`port 8000`) berjalan:

```bash
# 1. Uji coba (Dry Run) tanpa menyimpan ke database
curl -X POST http://localhost:8000/api/forecasts/sync \
  -H "Content-Type: application/json" \
  -d '{"dry_run": true}'

# 2. Jalankan sinkronisasi penuh & aktifkan model di PostgreSQL
curl -X POST http://localhost:8000/api/forecasts/sync \
  -H "Content-Type: application/json" \
  -d '{"aktifkan": true, "ensure_horizon_days_from_today": 35}'
```

Begitu model aktif di Backend, seluruh SQL View di PostgreSQL (`v_proyeksi_stok`, `v_rekomendasi_restok`, `v_perubahan_permintaan`, `v_keyakinan_model`) otomatis terisi dan siap ditampilkan di halaman **Dashboard**, **Inventory**, serta **AI Agent**.
