# Architecture: SAPA DINAS

```mermaid
flowchart LR
  P[Tax office staff] --> FE[Static frontend<br/>JS modules · Chart.js · docx]
  FE -->|supabase-js, JWT| API[Supabase API]
  API --> V[Analytical views<br/>v_status_kendaraan<br/>v_ringkasan_opd · v_efektivitas_spjt]
  V --> DB[(PostgreSQL<br/>agencies · vehicles · payments<br/>letters · history · audit_log)]
  DB -->|RLS per role + audit triggers| API
  FE -->|download| DOC[SPJT / STPD letters, Word & PDF]
  FE -. demo mode .-> M[js/demo-backend.js<br/>Supabase mock on localStorage]
```

- **Frontend** only displays results: payment status, bills and agency compliance are calculated **in the database** (views in `02_view.sql`).
- **Supabase API** passes queries with the user's identity; RLS decides what can be read or written.
- **Database** keeps the full trail (status history, transfers between agencies, automatic audit log).
- **Demo mode**: `demo-backend.js` replaces the server with synthetic data for 12 agencies and 260 vehicles.

## Folder structure
```
frontend/          # display layer (HTML + CSS + JavaScript modules), static hosting
  index.html
  css/             # styles and themes
  js/              # app modules, loaded in numbered order (00-config first)
  vendor/          # bundled third-party libraries (if any)
  data/            # SYNTHETIC demo data for serverless mode
backend/           # database schema / server-side service
docs/              # documentation and screenshots
```
