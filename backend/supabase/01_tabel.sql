-- =====================================================================
-- SAPA DINAS — Skema referensi basis data (PostgreSQL / Supabase)
-- Sistem Administrasi Pajak Kendaraan Dinas: monitoring PKB kendaraan
-- milik OPD + penerbitan Surat Pemberitahuan Jatuh Tempo (SPJT).
--
-- Berkas ini adalah REFERENSI ARSITEKTUR untuk portofolio: struktur tabel
-- disusun dari kueri yang dipakai frontend. Tidak berisi data apa pun.
-- Urutan jalankan: 01_tabel -> 02_view -> 03_keamanan_rls -> 04_audit
-- =====================================================================
create extension if not exists pgcrypto;

-- ---------- Master ----------
create table if not exists public.opd (
  id          uuid primary key default gen_random_uuid(),
  nama        text not null unique,
  alamat      text,
  created_at  timestamptz not null default now()
);

create table if not exists public.kendaraan (
  id               uuid primary key default gen_random_uuid(),
  nopol            text not null,
  nopol_cleaned    text generated always as (upper(regexp_replace(nopol, '\s', '', 'g'))) stored,
  nopol_lama       text,
  opd_id           uuid references public.opd(id) on delete set null,
  atas_nama        text,
  pemilik          text,
  alamat           text,
  merk             text,
  tipe             text,
  jenis_kendaraan  text,
  tahun            int check (tahun between 1950 and 2100),
  warna            text,
  no_rangka        text,
  no_mesin         text,
  tgl_akhir_pkb    date,
  bea_pkb_pok      numeric(14,0) default 0,
  jumlah_pkb       numeric(14,0) default 0,
  status_kendaraan text not null default 'aktif'
                   check (status_kendaraan in ('aktif','rusak','lelang','hilang','tidak_ditemukan','mutasi')),
  luar_daerah      boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create unique index if not exists ux_kendaraan_nopol on public.kendaraan (nopol_cleaned);
create index if not exists ix_kendaraan_opd   on public.kendaraan (opd_id);
create index if not exists ix_kendaraan_akhir on public.kendaraan (tgl_akhir_pkb);

-- Kendaraan yang ditahan dari impor (mis. menunggu verifikasi kepemilikan)
create table if not exists public.kendaraan_hold (
  nopol_cleaned text primary key,
  status        text not null default 'tahan',
  catatan       text,
  created_at    timestamptz not null default now()
);

-- ---------- Transaksi ----------
create table if not exists public.transaksi_pembayaran (
  id             uuid primary key default gen_random_uuid(),
  kendaraan_id   uuid not null references public.kendaraan(id) on delete cascade,
  tgl_bayar      date not null,
  periode        text generated always as (
                   extract(year from tgl_bayar)::int::text || '-' || lpad(extract(month from tgl_bayar)::int::text, 2, '0')) stored,
  sumber         text,                       -- e-Samsat, kasir, impor, dst.
  pkb_pokok      numeric(14,0) default 0,
  pkb_opsen_pok  numeric(14,0) default 0,
  created_at     timestamptz not null default now(),
  unique (kendaraan_id, tgl_bayar)
);
create index if not exists ix_trx_tgl on public.transaksi_pembayaran (tgl_bayar);

-- ---------- Surat SPJT (alur kerja: draft -> dicetak -> diserahkan -> ditindaklanjuti) ----------
create table if not exists public.surat_spjt (
  id               uuid primary key default gen_random_uuid(),
  kendaraan_id     uuid not null references public.kendaraan(id) on delete cascade,
  opd_id           uuid references public.opd(id) on delete set null,
  jenis            text not null default 'SPJT' check (jenis in ('SPJT','STPD','PEMUTAKHIRAN')),
  nomor_surat      text,
  status_workflow  text not null default 'draft'
                   check (status_workflow in ('draft','dicetak','diserahkan','ditindaklanjuti','batal')),
  tgl_draft        date not null default current_date,
  tgl_serah        date,
  dibuat_oleh      uuid,
  created_at       timestamptz not null default now()
);
create index if not exists ix_surat_kendaraan on public.surat_spjt (kendaraan_id);

-- ---------- Riwayat (jejak perubahan per kendaraan) ----------
create table if not exists public.riwayat_kendaraan (
  id           bigserial primary key,
  kendaraan_id uuid references public.kendaraan(id) on delete cascade,
  opd_id       uuid references public.opd(id) on delete set null,
  nopol        text,
  tanggal      timestamptz not null default now(),
  jenis        text not null,
  keterangan   text,
  oleh         uuid
);
create table if not exists public.riwayat_status (
  id           bigserial primary key,
  kendaraan_id uuid not null references public.kendaraan(id) on delete cascade,
  tanggal      timestamptz not null default now(),
  status_lama  text,
  status_baru  text not null,
  alasan       text,
  oleh         uuid
);
create table if not exists public.riwayat_mutasi (
  id             bigserial primary key,
  kendaraan_id   uuid not null references public.kendaraan(id) on delete cascade,
  tanggal        timestamptz not null default now(),
  opd_asal_id    uuid references public.opd(id),
  opd_tujuan_id  uuid references public.opd(id),
  oleh           uuid
);

-- ---------- Referensi tarif ----------
create table if not exists public.ref_parameter_pajak (
  kunci   text primary key,
  nilai   numeric not null,
  tanggal date,
  uraian  text
);
create table if not exists public.ref_golongan_jr (
  kode   text primary key,
  uraian text,
  tarif  numeric(14,0) not null
);
create table if not exists public.ref_jr_jenis_dasar (
  kode_jenis  text primary key,
  jenis_dasar text references public.ref_golongan_jr(kode)
);
create table if not exists public.njkb_ref (
  kode_merk text not null,
  tahun     int  not null,
  njkb      numeric(16,0),
  bobot     numeric(6,3),
  primary key (kode_merk, tahun)
);

-- ---------- Program pemutihan / keringanan ----------
create table if not exists public.pemutihan_program (
  id                     uuid primary key default gen_random_uuid(),
  nama                   text not null,
  tgl_mulai              date not null,
  tgl_selesai            date not null check (tgl_selesai >= tgl_mulai),
  hapus_denda_pkb        boolean default false,
  hapus_denda_jr         boolean default false,
  hapus_sanksi_admin     boolean default false,
  diskon_pokok_jr_persen numeric(5,2) default 0,
  diskon_ikut_opsen      boolean default true,
  catatan                text,
  created_at             timestamptz not null default now()
);
create table if not exists public.pemutihan_diskon_pokok (
  id          bigserial primary key,
  program_id  uuid not null references public.pemutihan_program(id) on delete cascade,
  min_tahun   int not null,
  diskon_persen numeric(5,2) not null
);

-- ---------- Pengaturan ----------
create table if not exists public.pengaturan_app (
  kunci      text primary key,
  nilai      text,
  updated_at timestamptz not null default now()
);
create table if not exists public.pengaturan_surat (
  jenis      text primary key,         -- SPJT / STPD / PEMUTAKHIRAN
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- ---------- Pengguna & peran ----------
create table if not exists public.pengguna (
  id     uuid primary key,              -- = auth.users.id
  nama   text,
  peran  text not null default 'petugas' check (peran in ('admin','petugas','pimpinan')),
  aktif  boolean not null default true
);
