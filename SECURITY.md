# Kebijakan Keamanan — SAPA DINAS

## Prinsip
1. **Tidak ada rahasia di repositori.** URL server, API key, token, dan password tidak pernah di-commit. Konfigurasi diisi saat deploy (`frontend/js/00-config.js` atau Script Properties), dan berkas `.env` diabaikan oleh `.gitignore`.
2. **Frontend hanya wadah tampilan.** Browser tidak memegang hak istimewa apa pun; semua aturan akses ditegakkan di sisi server/database.
3. **Hak akses minimum.** Pengunjung tanpa login tidak bisa membaca data; setiap peran hanya mendapat izin yang dibutuhkan.
4. **Data demo saja di repo publik.** Data asli instansi tidak pernah diunggah ke GitHub.

## Penerapan di aplikasi ini
- Peran `admin`, `petugas`, `pimpinan` di tabel `pengguna`; fungsi `peran_saya()` dipakai semua policy.
- Anon dicabut aksesnya dari semua tabel & view; view memakai `security_invoker` sehingga RLS tabel dasar tetap berlaku.
- Referensi tarif, program pemutihan, dan pengaturan hanya bisa diubah admin.
- `audit_log` diisi trigger di database, tidak ada policy UPDATE/DELETE.
- NIP pejabat, ID Google Drive, kop & logo instansi diganti placeholder pada versi publik.

## Kunci Supabase: anon vs service_role
| Kunci | Boleh di browser? | Keterangan |
|---|---|---|
| `anon` / publishable | Ya | Kunci publik; tanpa login hanya mendapat apa yang diizinkan policy RLS (di sini: tidak ada). |
| `service_role` / secret | **Tidak pernah** | Melewati RLS. Hanya untuk skrip server/admin, disimpan sebagai secret. |

## Lapisan lain
- Escape HTML untuk setiap teks dari data (mencegah XSS); tidak ada `eval` atas input pengguna.
- Impor Excel divalidasi per kolom sebelum dikirim ke server; baris anomali dipisahkan, bukan disimpan.
- Sesi login memakai JWT Supabase dengan masa berlaku terbatas; tombol *Keluar* menghapus sesi lokal.
- Audit trail untuk perubahan data penting.

## Melaporkan celah keamanan
Mohon jangan membuka *issue* publik. Hubungi pemilik repositori melalui pesan GitHub/LinkedIn.
