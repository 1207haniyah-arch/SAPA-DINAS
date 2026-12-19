-- =====================================================================
-- View analitik: logika bisnis dihitung DI DATABASE, frontend hanya
-- menampilkan hasil. (security_invoker = RLS tabel dasar tetap berlaku)
-- =====================================================================

create or replace view public.v_param_pajak with (security_invoker = true) as
select
  coalesce(max(nilai) filter (where kunci = 'opsen_persen'), 66)            as opsen_persen,
  max(tanggal)        filter (where kunci = 'opsen_persen')                 as tgl_mulai_opsen,
  coalesce(max(nilai) filter (where kunci = 'denda_pkb_persen_bulan'), 1)   as denda_persen_bulan,
  coalesce(max(nilai) filter (where kunci = 'denda_pkb_maks_bulan'), 24)    as denda_maks_bulan
from public.ref_parameter_pajak;

-- Status bayar per kendaraan + estimasi tagihan (maks. 5 tahun tunggakan)
create or replace view public.v_status_kendaraan with (security_invoker = true) as
with p as (select * from public.v_param_pajak),
trx as (
  select kendaraan_id, max(tgl_bayar) as tgl_bayar_terakhir
  from public.transaksi_pembayaran group by kendaraan_id
),
dasar as (
  select k.*, o.nama as nama_opd, t.tgl_bayar_terakhir,
    case
      when k.luar_daerah                                        then 'Luar Daerah'
      when k.tgl_akhir_pkb < current_date                       then 'Belum Bayar'
      when t.tgl_bayar_terakhir > k.tgl_akhir_pkb - 410         then 'Sudah Bayar'
      else 'Masih Aktif'
    end as status_bayar,
    least(5, greatest(0, ceil((current_date - k.tgl_akhir_pkb) / 365.0)))::int as jumlah_tahun_tunggakan,
    least((select denda_maks_bulan from p),
          greatest(0, ceil((current_date - k.tgl_akhir_pkb) / 30.0)))::int     as bulan_denda
  from public.kendaraan k
  left join public.opd o on o.id = k.opd_id
  left join trx t        on t.kendaraan_id = k.id
)
select d.*,
  (d.bea_pkb_pok * d.jumlah_tahun_tunggakan)                                           as spjt_pokok,
  round(d.bea_pkb_pok * (select denda_persen_bulan from p) / 100 * d.bulan_denda)      as spjt_denda_pkb,
  round(d.bea_pkb_pok * (select opsen_persen from p) / 100 * d.jumlah_tahun_tunggakan) as spjt_opsen,
  round(d.bea_pkb_pok * d.jumlah_tahun_tunggakan
        * (1 + (select opsen_persen from p) / 100)
        * (1 + (select denda_persen_bulan from p) / 100 * d.bulan_denda / greatest(d.jumlah_tahun_tunggakan,1))) as spjt_total
from dasar d;

-- Ringkasan kepatuhan per OPD
create or replace view public.v_ringkasan_opd with (security_invoker = true) as
select o.id as opd_id, o.nama as nama_opd,
  count(s.id)                                              as jumlah_kendaraan,
  count(*) filter (where s.status_bayar = 'Sudah Bayar')   as jumlah_sudah_bayar,
  count(*) filter (where s.status_bayar = 'Belum Bayar')   as jumlah_belum_bayar,
  coalesce(sum(s.spjt_total)     filter (where s.status_bayar = 'Belum Bayar'), 0) as total_tunggakan,
  coalesce(sum(s.spjt_denda_pkb) filter (where s.status_bayar = 'Belum Bayar'), 0) as total_denda_pkb,
  case when count(s.id) = 0 then 0
       else round(100.0 * count(*) filter (where s.status_bayar <> 'Belum Bayar') / count(s.id)) end as persentase_kepatuhan
from public.opd o
left join public.v_status_kendaraan s on s.opd_id = o.id
group by o.id, o.nama;

-- Realisasi penerimaan per bulan
create or replace view public.v_realisasi_bulanan with (security_invoker = true) as
select periode,
  sum(pkb_pokok)                     as total_pkb_pokok,
  sum(pkb_opsen_pok)                 as total_opsen,
  sum(pkb_pokok + pkb_opsen_pok)     as total_realisasi,
  count(*)                           as jumlah_transaksi
from public.transaksi_pembayaran
group by periode;

-- Efektivitas SPJT: apakah kendaraan dibayar SETELAH surat diserahkan?
create or replace view public.v_surat_spjt_bayar with (security_invoker = true) as
select s.*,
  (select min(t.tgl_bayar) from public.transaksi_pembayaran t
    where t.kendaraan_id = s.kendaraan_id and t.tgl_bayar >= coalesce(s.tgl_serah, s.tgl_draft)) as tgl_bayar_setelah_surat
from public.surat_spjt s
where s.status_workflow in ('diserahkan','ditindaklanjuti');

create or replace view public.v_efektivitas_spjt with (security_invoker = true) as
select count(*)                                       as total_diserahkan,
       count(tgl_bayar_setelah_surat)                 as total_bayar,
       case when count(*) = 0 then 0
            else round(100.0 * count(tgl_bayar_setelah_surat) / count(*)) end as persentase_efektivitas
from public.v_surat_spjt_bayar;

-- OPD yang punya kendaraan perlu SPJT (menunggak atau jatuh tempo <= 60 hari)
create or replace view public.v_perlu_spjt_opd with (security_invoker = true) as
select s.opd_id, s.nama_opd,
  count(*) as jumlah_perlu_spjt,
  count(*) filter (where exists (select 1 from public.surat_spjt x
                                  where x.kendaraan_id = s.id
                                    and x.status_workflow in ('diserahkan','ditindaklanjuti'))) as sudah_diserahkan
from public.v_status_kendaraan s
where s.status_kendaraan = 'aktif'
  and (s.status_bayar = 'Belum Bayar'
       or (s.tgl_akhir_pkb between current_date and current_date + 60 and s.status_bayar <> 'Sudah Bayar'))
group by s.opd_id, s.nama_opd;
