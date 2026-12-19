# SAPA DINAS backend: Supabase (PostgreSQL)

| File | Contents |
|---|---|
| `supabase/01_tabel.sql` | Agencies, vehicles, payments, SPJT letters (draft → printed → delivered → followed up), status and transfer history, tax rate references, amnesty programs, settings, users. |
| `supabase/02_view.sql` | Analytical views: payment status and estimated bill per vehicle, compliance summary per agency, monthly revenue, letter effectiveness, agencies that need letters. |
| `supabase/03_keamanan_rls.sql` | Row Level Security per role (admin / officer / management); anonymous users cannot read anything. |
| `supabase/04_audit.sql` | Automatic audit trail through triggers (cannot be edited or deleted from the app). |
| `supabase/05_seed_demo.sql` | Synthetic sample data for testing. |

Tested on PostgreSQL 16: an anonymous visitor reads 0 rows, and an officer can read data but cannot change tax rates.

### Demo adapter
`frontend/js/demo-backend.js` mimics the `supabase-js` API (query builder, views, RPC, auth) on top of localStorage, so the same frontend can run without a server. In production this file is not loaded and the app talks to Supabase.
