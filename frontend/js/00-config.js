/* Konfigurasi koneksi backend.
 * - Versi demo ini SENGAJA kosong: aplikasi berjalan dengan data dummy.
 * - Untuk produksi isi URL proyek Supabase + ANON key (kunci publik, aman di browser
 *   karena akses data dibatasi Row Level Security di database).
 * - JANGAN PERNAH menaruh service_role key / password di sini. Lihat SECURITY.md. */
const SUPABASE_URL = "https://demo.invalid";   /* demo: ditangani js/demo-backend.js */
const SUPABASE_ANON_KEY = "demo";
