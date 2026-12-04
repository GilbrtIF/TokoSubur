# Data Processing Review Workflow (Point C)

## Tujuan dan batas tanggung jawab

Point C menyediakan review hasil full-batch Data Processing. Keputusan `approve` hanya menyatakan hasil processing telah ditinjau dan boleh diteruskan ke tahap import strategy berikutnya. Endpoint review **tidak** menulis ke `products`, `transactions`, `transaction_items`, `stock_movements`, atau tabel operasional lain.

Semua endpoint berada di bawah `/api/data-processing` dan membutuhkan JWT dengan role `admin` atau `owner`.

## Penyimpanan artefak

FastAPI menyimpan run sementara sesuai TTL. Setelah FastAPI menyelesaikan pipeline, Express mengunduh:

- `processing_artifacts.zip` (arsip seluruh output dan laporan pendukung)
- setiap CSV yang tercantum pada `table_manifest` (17 tabel)

Lalu Express menyimpan objek ke storage sebelum menandai run siap direview.

### Development lokal

Jika `SUPABASE_URL` dan `SUPABASE_SERVICE_ROLE_KEY` tidak diisi serta `NODE_ENV` bukan `production`, artefak disimpan di:

```text
apps/api/.data-processing-artifacts/runs/<run-id>/
```

Direktori ini dikecualikan dari Git.

### Production

Buat bucket **private** bernama `data-processing-artifacts` di Supabase Storage. Bucket harus sudah ada sebelum upload pertama.

Tambahkan environment variables pada Main Back-End:

```env
SUPABASE_URL=https://<project-ref>.supabase.co
SUPABASE_SERVICE_ROLE_KEY=<secret-service-role-key>
DATA_PROCESSING_STORAGE_BUCKET=data-processing-artifacts
DATA_PROCESSING_ARTIFACT_MAX_BYTES=314572800
```

Service role key hanya boleh disimpan di environment backend/Railway, tidak boleh di React, tidak boleh di-commit, dan tidak boleh dikirim lewat chat. Untuk production, aplikasi menolak fallback ke local storage.

Key pada `data_processing_runs.artifact_storage_key` menggunakan format internal `local:runs/<run-id>` atau `supabase:runs/<run-id>`; nilai ini tidak dikirim sebagai URL publik ke frontend.

## Migration

Jalankan dari `apps/api`:

```powershell
npm run migrate -- up
```

Migration `1795624330000_add-data-processing-review-workflow.js`:

- menambahkan keputusan dan metadata reviewer ke `data_processing_runs`;
- menambahkan status `rejected`;
- membuat `data_processing_run_events` sebagai audit trail;
- menambahkan indeks untuk daftar review dan riwayat event.

## API endpoints

Semua path berikut menggunakan prefix `/api/data-processing`.

### 1. Daftar processing runs

```http
GET /runs?status=needs_review&page=1&limit=20
```

`status` opsional. Nilai valid: `processing`, `needs_review`, `approved`, `rejected`, `importing`, `completed`, `failed`, `expired`. `limit` maksimal 100.

Response berisi `items` dan `pagination`.

### 2. Detail processing run

```http
GET /runs/:runId
```

Mengembalikan summary, manifest, status review, dan URL endpoint download/preview.

### 3. Preview tabel

```http
GET /runs/:runId/tables/:tableName/preview?page=1&limit=25&search=KCL
```

- `page`: mulai dari 1.
- `limit`: 1–100, default 25.
- `search`: pencarian teks pada semua kolom.
- `stage`: filter kolom `tahap` jika tersedia.
- `reason`: filter `alasan` atau `jenis_alasan` jika tersedia.
- `category`: filter kolom `kategori` jika tersedia.

Endpoint membaca CSV tersimpan dan mengembalikan baris untuk halaman yang diminta. Untuk sementara, pencarian memindai CSV dari awal pada setiap request; implementasi staging/index database dapat dipertimbangkan jika volume data tumbuh jauh lebih besar.

### 4. Baris ditolak

```http
GET /runs/:runId/rejected-rows?page=1&limit=25&stage=offline&reason=SKU
```

Menggunakan tabel `laporan_ditolak.csv`.

### 5. Change log

```http
GET /runs/:runId/change-log?page=1&limit=25&stage=offline&category=normalisasi
```

Menggunakan tabel `change_log.csv`.

### 6. Riwayat event

```http
GET /runs/:runId/events
```

Mengembalikan event dari `data_processing_run_events` secara kronologis.

### 7. Keputusan review

```http
POST /runs/:runId/review
Content-Type: application/json

{
  "decision": "approve",
  "note": "Laporan penolakan telah ditinjau; 441 baris tidak dimasukkan ke tahap import."
}
```

Gunakan `decision: "reject"` untuk menolak run. `note` wajib untuk kedua keputusan, maksimal 2.000 karakter.

Aturan:

- hanya run berstatus `needs_review` yang dapat diputuskan;
- artefak harus sudah tersimpan secara persisten;
- keputusan dicatat bersama user, waktu, note, dan event audit dalam satu transaksi PostgreSQL;
- run yang sudah `approved` atau `rejected` tidak dapat direview ulang melalui endpoint ini;
- `approve` **tidak** melakukan commit/import data ke database operasional.

### 8. Unduhan

```http
GET /runs/:runId/artifacts
GET /runs/:runId/tables/:tableName
```

Unduhan baru membaca penyimpanan persisten. Run lama yang dibuat sebelum Point C dan belum memiliki `artifact_storage_key` masih menggunakan FastAPI selama TTL masih berlaku.

## Status lifecycle

```text
processing -> needs_review -> approved
                          -> rejected

processing -> failed
needs_review (tanpa penyimpanan persisten) -> expired setelah TTL FastAPI
```

`approved` berarti hasil ditinjau, bukan berarti data sudah diimpor. Tahap import permanen akan dirancang terpisah pada Point D.

## Pemeriksaan database

```sql
SELECT
  run_id,
  status,
  artifact_storage_key,
  review_decision,
  reviewed_by_username,
  reviewed_at,
  review_note
FROM public.data_processing_runs
ORDER BY created_at DESC
LIMIT 20;
```

Audit trail:

```sql
SELECT
  event_id,
  run_id,
  actor_username,
  event_type,
  from_status,
  to_status,
  note,
  created_at
FROM public.data_processing_run_events
WHERE run_id = '<run-uuid>'
ORDER BY created_at, event_id;
```

## Catatan run lama

Run yang dibuat sebelum Point C tidak otomatis memiliki `artifact_storage_key`; run lama dapat diunduh dari FastAPI selama TTL, tetapi tidak dapat disetujui karena belum ada salinan artefak persisten. Buat run baru setelah Point C diterapkan untuk menguji keseluruhan workflow.
