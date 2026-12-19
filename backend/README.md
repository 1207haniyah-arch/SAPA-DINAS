# Backend SAPA DINAS — Supabase (PostgreSQL)

| Berkas | Isi |
|---|---|
| `supabase/01_tabel.sql` | OPD, kendaraan, transaksi pembayaran, surat SPJT (alur draft → dicetak → diserahkan → ditindaklanjuti), riwayat status & mutasi, referensi tarif, program pemutihan, pengaturan, pengguna. |
| `supabase/02_view.sql` | View analitik: status bayar & estimasi tagihan per kendaraan, ringkasan kepatuhan per OPD, realisasi bulanan, efektivitas SPJT, OPD yang perlu disurati. |
| `supabase/03_keamanan_rls.sql` | Row Level Security per peran (admin / petugas / pimpinan); anon tidak bisa membaca apa pun. |
| `supabase/04_audit.sql` | Audit trail otomatis lewat trigger (tidak bisa diubah/dihapus dari aplikasi). |
| `supabase/05_seed_demo.sql` | Data contoh fiktif untuk mencoba. |

Diuji di PostgreSQL 16: pengunjung anon membaca 0 baris, petugas membaca data tetapi tidak bisa mengubah referensi tarif.

### Adapter mode demo
`frontend/js/demo-backend.js` meniru API `supabase-js` (query builder, view, RPC, auth) di atas localStorage, sehingga frontend yang **sama persis** bisa dicoba tanpa server. Di produksi berkas ini tidak dimuat dan aplikasi memakai Supabase sungguhan.
