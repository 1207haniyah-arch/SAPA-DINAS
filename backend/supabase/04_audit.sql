-- =====================================================================
-- Audit trail: setiap INSERT/UPDATE/DELETE pada tabel penting dicatat
-- otomatis oleh trigger (tidak bergantung pada frontend).
-- =====================================================================
create table if not exists public.audit_log (
  id          bigserial primary key,
  waktu       timestamptz not null default now(),
  oleh        uuid default auth.uid(),
  aksi        text not null,
  entitas     text not null,
  entitas_id  text,
  detail      jsonb not null default '{}'::jsonb
);
alter table public.audit_log enable row level security;
revoke all on public.audit_log from anon;
drop policy if exists audit_baca_admin on public.audit_log;
create policy audit_baca_admin on public.audit_log for select to authenticated using (public.peran_saya() = 'admin');
drop policy if exists audit_tulis on public.audit_log;
create policy audit_tulis on public.audit_log for insert to authenticated with check (oleh = auth.uid());
-- tidak ada policy UPDATE/DELETE: log tidak bisa diubah dari aplikasi

create or replace function public.catat_audit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.audit_log (oleh, aksi, entitas, entitas_id, detail)
  values (auth.uid(), tg_op, tg_table_name,
          (case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end) ->> 'id',
          case when tg_op = 'UPDATE' then jsonb_build_object('lama', to_jsonb(old), 'baru', to_jsonb(new))
               when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end);
  return coalesce(new, old);
end $$;

do $$ declare t text; begin
  foreach t in array array['kendaraan','transaksi_pembayaran','surat_spjt','pemutihan_program','ref_parameter_pajak'] loop
    execute format('drop trigger if exists trg_audit on public.%I', t);
    execute format('create trigger trg_audit after insert or update or delete on public.%I for each row execute function public.catat_audit()', t);
  end loop;
end $$;

-- updated_at otomatis
create or replace function public.set_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists trg_updated on public.kendaraan;
create trigger trg_updated before update on public.kendaraan for each row execute function public.set_updated_at();
