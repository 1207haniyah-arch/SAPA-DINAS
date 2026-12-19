-- =====================================================================
-- Keamanan: Row Level Security (RLS) + peran pengguna
-- Prinsip: anon (tanpa login) TIDAK bisa membaca apa pun.
--          petugas/pimpinan membaca; hanya admin & petugas yang menulis;
--          hanya admin yang mengubah referensi tarif & pengaturan.
-- =====================================================================

create or replace function public.peran_saya() returns text
language sql stable security definer set search_path = public as $$
  select peran from public.pengguna where id = auth.uid() and aktif
$$;
revoke all on function public.peran_saya() from public;
grant execute on function public.peran_saya() to authenticated;

-- Profil pengguna dibuat otomatis saat akun baru terdaftar (peran default: petugas)
create or replace function public.buat_profil_pengguna() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.pengguna (id, nama) values (new.id, coalesce(new.raw_user_meta_data->>'nama', new.email))
  on conflict (id) do nothing;
  return new;
end $$;
do $$ begin
  if to_regclass('auth.users') is not null then
    drop trigger if exists trg_profil_pengguna on auth.users;
    create trigger trg_profil_pengguna after insert on auth.users
      for each row execute function public.buat_profil_pengguna();
  end if;
end $$;

do $$
declare
  t text;
  data_tbl  text[] := array['opd','kendaraan','kendaraan_hold','transaksi_pembayaran','surat_spjt',
                            'riwayat_kendaraan','riwayat_status','riwayat_mutasi','njkb_ref'];
  admin_tbl text[] := array['ref_parameter_pajak','ref_golongan_jr','ref_jr_jenis_dasar',
                            'pemutihan_program','pemutihan_diskon_pokok','pengaturan_app','pengaturan_surat'];
begin
  foreach t in array data_tbl || admin_tbl || array['pengguna'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;

  -- tabel operasional: semua peran aktif membaca, admin/petugas menulis
  foreach t in array data_tbl loop
    execute format('drop policy if exists baca on public.%I', t);
    execute format('create policy baca on public.%I for select to authenticated using (public.peran_saya() is not null)', t);
    execute format('drop policy if exists tulis on public.%I', t);
    execute format($p$create policy tulis on public.%I for all to authenticated
                     using (public.peran_saya() in ('admin','petugas'))
                     with check (public.peran_saya() in ('admin','petugas'))$p$, t);
  end loop;

  -- referensi & pengaturan: semua membaca, hanya admin menulis
  foreach t in array admin_tbl loop
    execute format('drop policy if exists baca on public.%I', t);
    execute format('create policy baca on public.%I for select to authenticated using (public.peran_saya() is not null)', t);
    execute format('drop policy if exists tulis on public.%I', t);
    execute format($p$create policy tulis on public.%I for all to authenticated
                     using (public.peran_saya() = 'admin') with check (public.peran_saya() = 'admin')$p$, t);
  end loop;
end $$;

-- pengguna: lihat profil sendiri; admin mengelola semua
drop policy if exists profil_sendiri on public.pengguna;
create policy profil_sendiri on public.pengguna for select to authenticated using (id = auth.uid());
drop policy if exists admin_kelola on public.pengguna;
create policy admin_kelola on public.pengguna for all to authenticated
  using (public.peran_saya() = 'admin') with check (public.peran_saya() = 'admin');

-- view mengikuti RLS tabel dasar (security_invoker); anon tidak diberi akses
revoke all on public.v_status_kendaraan, public.v_ringkasan_opd, public.v_realisasi_bulanan,
              public.v_surat_spjt_bayar, public.v_efektivitas_spjt, public.v_perlu_spjt_opd,
              public.v_param_pajak from anon;
