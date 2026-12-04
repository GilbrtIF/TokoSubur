# Integrasi Main Back-End dengan Data Processing FastAPI

Dokumen ini menjelaskan implementasi Integration Layer (A) dan Processing Run Management (B).

## Batas tanggung jawab

- Express menerima autentikasi JWT, otorisasi pengguna, upload ZIP, pencatatan run, dan akses hasil.
- Data Processing FastAPI menjalankan full-batch wrangling dan menyimpan artefak sementara.
- PostgreSQL menyimpan metadata run pada `data_processing_runs`; isi CSV tidak disimpan oleh tabel ini.
- `import_batches` tetap mencatat import yang benar-benar ditulis ke tabel operasional. Jangan menggunakan tabel itu untuk run yang baru selesai diproses.
- Import stok/transaksi individual yang sudah ada tidak diubah.

## Konfigurasi `.env`

Tambahkan ke `apps/api/.env`:

```env
DATA_PROCESSING_SERVICE_URL=http://localhost:8001
DATA_PROCESSING_SERVICE_API_KEY=nilai_yang_sama_dengan_DATA_PROCESSING_API_KEY_di_fastapi
DATA_PROCESSING_TIMEOUT_MS=300000
DATA_PROCESSING_UPLOAD_MAX_BYTES=52428800
```

`DATA_PROCESSING_SERVICE_API_KEY` harus sama dengan `DATA_PROCESSING_API_KEY` pada `apps/data-processing/.env`. Jangan commit file `.env`.

Upload middleware menyimpan ZIP di direktori sementara sistem operasi. Direktori dapat ditentukan menggunakan `DATA_PROCESSING_UPLOAD_DIR`; subdirektori `tokosubur-data-processing-uploads` akan dibuat otomatis. File upload lokal dihapus setelah request ke FastAPI selesai, baik berhasil maupun gagal.

Batas upload Express default 50 MiB harus selaras dengan `UPLOAD_MAX_BYTES=52428800` pada FastAPI.

## Migration

Dari `apps/api`:

```powershell
npm run migrate -- up
```

Pada snapshot source sebelum patch ini, jumlah migration adalah 27. Setelah migration baru diterapkan, jumlah yang diharapkan menjadi 28. Pastikan migration dijalankan dengan role migration (`adminu`) yang menerima default privileges untuk `tokosubur_app`.

Verifikasi di PostgreSQL:

```sql
\d data_processing_runs

SELECT status, COUNT(*)
FROM data_processing_runs
GROUP BY status;
```

Migration baru membuat `data_processing_runs`. Jalankan migration pada database development terlebih dahulu, verifikasi tabel dan indeks, baru terapkan pada database lain.

Rollback satu migration terakhir (hanya bila belum ada data run yang perlu dipertahankan):

```powershell
npm run migrate -- down
```

## Endpoint Express

Semua endpoint berada di bawah `/api/data-processing` dan memerlukan JWT Bearer.

| Method | Path | Akses | Fungsi |
|---|---|---|---|
| POST | `/runs` | admin, owner | Upload ZIP dan jalankan full-batch processing |
| GET | `/runs/:runId` | admin, owner | Baca metadata run dari PostgreSQL |
| GET | `/runs/:runId/artifacts` | admin, owner | Proxy unduhan ZIP artefak dari FastAPI |
| GET | `/runs/:runId/tables/:tableName` | admin, owner | Proxy unduhan CSV tabel yang terdaftar pada manifest run |

Upload menggunakan `multipart/form-data` dengan field `file` berformat `.zip`.

Contoh:

```powershell
curl.exe -i -X POST `
  -H "Authorization: Bearer <JWT>" `
  -F "file=@D:\programs\tokosubur\source_bundle.zip" `
  http://localhost:3000/api/data-processing/runs
```

Respons sukses menggunakan HTTP 201. Field `data.runId` adalah ID internal Main Back-End yang dipakai untuk endpoint GET. ID run FastAPI disimpan terpisah pada database dan tidak diekspos sebagai ID publik. Link unduhan yang dikembalikan pada `data.tables.*.downloadUrl` dan `data.artifacts.archive` menunjuk ke proxy Express, bukan URL FastAPI.

Contoh membaca run:

```powershell
curl.exe -H "Authorization: Bearer <JWT>" `
  http://localhost:3000/api/data-processing/runs/<RUN_ID>
```

Unduh satu tabel:

```powershell
curl.exe -L -H "Authorization: Bearer <JWT>" `
  -o transactions.csv `
  http://localhost:3000/api/data-processing/runs/<RUN_ID>/tables/transactions
```

Unduh semua artefak:

```powershell
curl.exe -L -H "Authorization: Bearer <JWT>" `
  -o processing-artifacts.zip `
  http://localhost:3000/api/data-processing/runs/<RUN_ID>/artifacts
```

## Status run

Tabel `data_processing_runs` mendukung status:

- `processing`: run telah dicatat Express dan request sedang dikirim ke FastAPI.
- `needs_review`: FastAPI selesai, tetapi terdapat baris yang perlu diperiksa.
- `completed`: FastAPI selesai tanpa baris yang ditolak.
- `failed`: request atau pemrosesan gagal.
- `expired`: artefak FastAPI telah melewati waktu retensi.
- `approved`, `importing`: disediakan untuk workflow approval/import tahap berikutnya; belum digunakan oleh implementasi ini.

`needs_review` dan `completed` adalah status pemrosesan, bukan status import database. `import_batches` tetap digunakan pada saat data benar-benar dimasukkan ke tabel operasional.

## Catatan operasional dan batasan saat ini

1. Express menggunakan UUID internal sendiri sebagai `run_id`, sedangkan `service_run_id` menyimpan UUID dari FastAPI. Jika FastAPI gagal, respons error upload menyertakan `data.runId` internal agar run gagal tetap dapat ditelusuri melalui endpoint detail.
2. `source_sha256` dihitung dan disimpan untuk audit identitas arsip; belum digunakan sebagai aturan deduplikasi.
3. File ZIP dibatasi 50 MiB dan ditampung di disk oleh Multer. Client membaca file ke buffer sebelum membentuk native `FormData`; batas tersebut menjaga kebutuhan memori tetap terkendali untuk tahap awal.
4. Unduhan artefak dan tabel diproxy secara streaming dari FastAPI ke pemanggil Express.
5. Metadata run disimpan di PostgreSQL, tetapi konten artefak masih berada di storage sementara FastAPI (default retensi 12 jam). `artifact_storage_key` disediakan untuk integrasi storage persisten pada tahap berikutnya.
6. Bila request upload timeout setelah FastAPI menerima file, hasil remote mungkin sudah selesai meskipun Express mencatat `failed`. Rekonsiliasi untuk kondisi timeout ambigu dan retry idempotent perlu dirancang sebelum production.
7. Belum ada approval, import ke tabel operasional, atau perubahan pada `stockImportService`/`transactionService`. Tahapan itu sengaja dipisahkan.

## Keamanan

- Endpoint POST dibatasi untuk role `admin` dan `owner`.
- Semua endpoint memerlukan JWT yang valid dan role `admin` atau `owner` karena hasil batch berisi data transaksi dan finansial.
- API key Data Processing hanya dipakai dari Express ke FastAPI dan tidak dikirim ke browser.
- Nama tabel divalidasi dan harus ada pada table manifest run sebelum proxy download.
- File upload diterima hanya dengan ekstensi `.zip`; validasi struktur/keamanan isi arsip dilakukan kembali oleh FastAPI.
