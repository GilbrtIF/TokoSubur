# Pedoman Proyek TokoSubur (Subur Online)

Panduan ini dipakai oleh anggota tim untuk menyiapkan lingkungan kerja, membagi tanggung jawab, menguji perubahan, dan menyiapkan rilis TokoSubur.

## 1. Tujuan dan pengguna

TokoSubur membantu pemilik dan pengelola UMKM toko pertanian mencatat penjualan dan persediaan, memeriksa hasil impor, serta meninjau performa toko fisik dan marketplace. Pemilik menggunakan Dashboard dan Sales Analytics untuk meninjau omzet serta kebutuhan restok. Pengelola operasional menggunakan Inventory dan Transactions untuk mencatat barang, membuat nota, dan merekam hasil stok opname.

## 2. Struktur dan tanggung jawab

| Bagian | Lokasi | Tanggung jawab |
|---|---|---|
| Web | [apps/web](apps/web) | Halaman React, formulir, state, grafik, dan integrasi API |
| API | [apps/api](apps/api) | Autentikasi, validasi, aturan bisnis, transaksi, dan akses database |
| Layanan data dan AI | [apps/fastapi](apps/fastapi) | Pemrosesan berkas, analitik, inferensi N-HiTS, dan asisten AI |
| Database | [apps/api/migrations](apps/api/migrations) | Migrasi dan objek PostgreSQL, termasuk tabel serta view |
| Kontrak API | [api-contract.md](apps/api/docs/api-contract.md) | Acuan endpoint dan bentuk data antarlapisan |

Pembagian kerja awal tim mengikuti pedoman sebelumnya. Koordinasikan perubahan lintas layanan dengan penanggung jawab terkait agar perubahan kontrak, pengujian, dan deployment dapat ditinjau bersama.

| Anggota | Fokus |
|---|---|
| Gilbert | Koordinasi proyek, integrasi full stack, Dashboard, antarmuka asisten AI, dan pengujian |
| Reyana | Frontend Inventory, Transactions, Sales Analytics, dan login |
| Anisa | Express, aturan bisnis, PostgreSQL, dan migrasi |
| Jauza | API asisten AI, integrasi model bahasa, dan RAG |
| Kukuh | Integrasi model prediksi dan layanan inferensi |
| Zuyyina | Data science, penyiapan dataset, dan evaluasi model |

## 3. Mulai bekerja

1. Ikuti [petunjuk setup di README utama](README.md) untuk menyiapkan Node.js, Python, dan PostgreSQL.
2. Salin konfigurasi dari masing-masing berkas contoh. Pastikan Express dan FastAPI terhubung ke layanan lokal yang sesuai, lalu jalankan migrasi dari akun yang memiliki hak migrasi.
3. Jalankan web, Express, dan FastAPI di terminal terpisah. Periksa web di port 5173, Express di port 3000, dan FastAPI di port 8000 sesuai konfigurasi standar.
4. Masuk dengan akun uji. Untuk pengujian yang menulis data, gunakan database pengembangan dan data contoh yang bisa ditelusuri.

## 4. Alur Git dan Pull Request

- Ambil perubahan terbaru dari main sebelum memulai pekerjaan. Buat branch dari main yang sudah mutakhir.
- Gunakan nama yang menjelaskan tujuan, misalnya feat/dashboard-prediksi-bulanan, fix/import-stok, atau docs/pedoman-proyek.
- Pisahkan pekerjaan per tujuan. Pedoman tim menetapkan satu perubahan kecil per PR dengan batas 400 baris perubahan.
- Periksa daftar file yang akan di-commit dan isi diff sebelum push. Kirim perubahan melalui PR ke main dan minta tinjauan dari anggota yang menangani area tersebut.
- Setelah disetujui, gunakan **Squash and merge** dan hapus branch fitur sesuai alur tim. Jika kendala belum terselesaikan setelah 30 menit, sampaikan langkah yang sudah dicoba dan bukti error ke tim.

Isi deskripsi PR dengan tujuan, perubahan utama, cara menguji, dan dampak terhadap database atau konfigurasi. Sertakan tangkapan layar untuk perubahan UI dan contoh respons yang sudah disamarkan untuk perubahan API.

## 5. Aturan perubahan data dan kontrak

- Jika mengubah respons API, periksa route, validator, service, repository, dan pemakai respons di web. Perbarui kontrak API jika nama field, tipe, periode, atau status respons berubah.
- Pada alur impor, uji pratinjau sebelum penyimpanan. Periksa kasus valid, baris kosong, duplikat, dan data yang tidak sesuai template. Pastikan impor ulang mengikuti aturan deduplikasi yang berlaku.
- Bedakan **stok sistem** yang berasal dari mutasi dengan **stok fisik** yang berasal dari opname. Untuk menguji dampak penjualan atau barang masuk, bandingkan stok sistem dan riwayat mutasi sebelum dan sesudah penyimpanan.
- Untuk prediksi, periksa model aktif, periode, dan granularitas hasil. Dashboard dapat membaca total bulanan atau menjumlahkan hasil harian lengkap pada bulan yang dipilih. Sinkronisasi bulanan menggunakan model yang sudah dilatih dan mengambil histori sesuai batas kelengkapan data. Catat periode sumber saat menguji hasil.
- Buat migrasi baru jika struktur database memang perlu berubah. Uji migrasi pada database pengembangan dan catat cara pemulihannya di PR.

## 6. Pengujian dan bukti

| Area | Pemeriksaan |
|---|---|
| Web | Jalankan npm run lint dan npm run build dari apps/web. Periksa tampilan desktop dan mobile, termasuk kondisi memuat, kosong, dan gagal. |
| Express | Jalankan npm test dari apps/api. Uji endpoint terkait dengan akun yang perannya sesuai. |
| FastAPI | Jalankan pengujian pytest yang relevan dari apps/fastapi. Periksa /health dan /ready sesuai modul yang diubah. |
| Pengujian manual | Catat prasyarat, langkah, hasil aktual, dan bukti. Gunakan [panduan Postman](apps/api/postman/README.md) untuk pengujian API. |

Gunakan status **Lulus**, **Gagal**, atau **Terhalang** sesuai hasil aktual. Untuk kasus terhalang, tulis penyebabnya, misalnya layanan belum aktif atau data uji belum tersedia. Sebagai contoh, pada uji stok awal 20 unit, gunakan riwayat mutasi untuk membuktikan bahwa penjualan 5 unit mengubah saldo menjadi 15 dan barang masuk 10 unit mengubahnya menjadi 25.

## 7. Rilis dan perlindungan data

- Cocokkan konfigurasi lingkungan web, Express, FastAPI, dan PostgreSQL sebelum rilis. Setelah deployment, periksa koneksi antarlayanan, login akun uji, dan alur yang terdampak.
- Untuk rilis yang menyentuh prediksi, periksa bahwa model berhasil dimuat dan hasil tersedia untuk periode target. Catat waktu pemeriksaan, lingkungan, dan hasilnya.
- Simpan kata sandi, token, service key, dan URL database yang memuat kredensial di konfigurasi lingkungan. Gunakan .env.example untuk contoh tanpa nilai rahasia.
- Gunakan data sintetis untuk fixture dan demo. Samarkan identitas pelanggan, nomor pesanan, serta informasi finansial pribadi sebelum melampirkan bukti. Bagikan kredensial demo kepada penguji secara terpisah dari kredensial owner.

