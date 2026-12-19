# Arsitektur — SAPA DINAS

```mermaid
flowchart LR
  P[Petugas UPTD] --> FE[Frontend statis<br/>modul JS · Chart.js · docx]
  FE -->|supabase-js, JWT| API[Supabase API]
  API --> V[View analitik<br/>v_status_kendaraan<br/>v_ringkasan_opd · v_efektivitas_spjt]
  V --> DB[(PostgreSQL<br/>opd · kendaraan · transaksi<br/>surat_spjt · riwayat · audit_log)]
  DB -->|RLS per peran + trigger audit| API
  FE -->|unduh| DOC[Surat SPJT / STPD Word & PDF]
  FE -. mode demo .-> M[js/demo-backend.js<br/>Supabase tiruan di localStorage]
```

- **Frontend** hanya menampilkan: status bayar, tagihan, dan kepatuhan OPD dihitung **di database** (view `02_view.sql`).
- **Supabase API** meneruskan kueri dengan identitas pengguna; RLS menentukan apa yang boleh dibaca/ditulis.
- **Database** menyimpan seluruh jejak (riwayat status, mutasi antar-OPD, audit log otomatis).
- **Mode demo**: `demo-backend.js` menggantikan server dengan data sintetis 12 OPD & 260 kendaraan.

## Struktur folder
```
frontend/          # tampilan (HTML + CSS + modul JavaScript), bisa di-host statis
  index.html
  css/             # gaya & tema
  js/              # modul aplikasi, urut sesuai nomor (00-config dimuat pertama)
  vendor/          # pustaka pihak ketiga yang di-bundle (bila ada)
  data/            # DATA DEMO sintetis untuk mode tanpa server
backend/           # skema database / layanan server
docs/              # dokumentasi & tangkapan layar
```
