# SAPA DINAS — Monitoring Pajak Kendaraan Dinas per OPD

> **Versi demo portofolio.** Semua data di repositori ini fiktif. Lihat [Kenapa memakai data demo?](#kenapa-memakai-data-demo) · [Arsitektur](docs/ARCHITECTURE.md) · [Keamanan](SECURITY.md)

Memantau kepatuhan PKB kendaraan dinas milik setiap OPD dan menerbitkan Surat Pemberitahuan Jatuh Tempo (SPJT) secara terkelola.

**English summary:** SAPA DINAS monitors motor-vehicle tax compliance for government-owned vehicles across regional agencies (OPD), estimates arrears with penalties, and manages the full warning-letter workflow (draft, printed, delivered, followed up) with Word/PDF generation. Business logic lives in PostgreSQL views behind role-based row-level security and database-side audit triggers. This public demo runs the same frontend against an in-browser mock backend with synthetic data.

## Masalah yang diselesaikan
Kendaraan dinas yang menunggak pajak tersebar di puluhan OPD dan sulit ditagih karena datanya terpisah-pisah. SAPA DINAS menyatukan data kendaraan, pembayaran, dan surat per OPD sehingga petugas tahu siapa yang harus disurati dan apakah surat berhasil mendorong pembayaran.

## Fitur utama
- **Dashboard & Ringkasan OPD**: jumlah kendaraan, sudah/belum bayar, total tunggakan, persentase kepatuhan.
- **Rincian tagihan** per kendaraan: pokok PKB, opsen 66%, denda, SWDKLLJ, maks. 5 tahun.
- **Surat SPJT / STPD** Word & PDF dengan alur kerja dan nomor surat.
- **Efektivitas SPJT**, statistik & laporan, profiling penagihan.
- **Impor** master, NJKB, perubahan status, riwayat penerbitan; **program pemutihan** dengan diskon bertingkat.
- **Log audit** dan pengaturan surat.

## Arsitektur singkat
| Lapisan | Isi | Folder |
|---|---|---|
| Frontend | JavaScript modular, Chart.js, docx, supabase-js | `frontend/` |
| Backend | PostgreSQL/Supabase: 18 tabel, 7 view analitik, RLS per peran, trigger audit | `backend/supabase/` |
| Adapter demo | Supabase tiruan di localStorage | `frontend/js/demo-backend.js` |

Detail alur data ada di [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Kenapa memakai data demo?
Aplikasi ini dipakai untuk pekerjaan nyata di instansi pemerintah dan mengolah data wajib pajak yang **bersifat rahasia** (UU Perpajakan & UU Pelindungan Data Pribadi). Karena itu repositori publik ini adalah **versi demo**:
- Seluruh nama, alamat, nomor telepon, nomor polisi, NIP, dan nominal adalah **data sintetis** yang dibangkitkan program, bukan data asli yang disamarkan.
- Angka agregat diacak/diskalakan sehingga tidak mencerminkan penerimaan pajak sebenarnya.
- URL server, API key, token, kop surat resmi, logo instansi, dan kontak petugas **dihapus**.
- Kode program, logika bisnis, struktur basis data, dan alur kerja **sama dengan versi produksi**.

## Cara mencoba
- **Online:** buka halaman GitHub Pages repositori ini (Settings → Pages → branch `main`, folder `/`).
- **Lokal:** buka `frontend/index.html` di browser. Tidak perlu instalasi; data demo langsung termuat.
- Tautan **Reset data demo** di banner atas mengembalikan data contoh ke awal.

## Tangkapan layar
| Dashboard | Ringkasan OPD |
|---|---|
| ![](docs/screenshots/01-dashboard.png) | ![](docs/screenshots/02-ringkasan-opd.png) |
| **Surat SPJT** | **Statistik & Laporan** |
| ![](docs/screenshots/03-surat-spjt.png) | ![](docs/screenshots/04-statistik.png) |

---
Dibuat oleh **Hani** · UPTD PPRD Wilayah Samarinda, Bapenda Provinsi Kalimantan Timur.
