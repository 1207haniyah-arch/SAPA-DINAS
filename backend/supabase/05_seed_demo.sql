-- Data contoh FIKTIF untuk mencoba skema (bukan data asli).
insert into public.ref_parameter_pajak values
  ('opsen_persen', 66, '2025-01-05', 'Opsen PKB (persen dari pokok)'),
  ('denda_pkb_persen_bulan', 1, null, 'Denda PKB per bulan (persen)'),
  ('denda_pkb_maks_bulan', 24, null, 'Batas bulan denda PKB')
on conflict do nothing;
insert into public.ref_golongan_jr values ('II','Sepeda motor > 50 cc',35000), ('V','Mobil penumpang / pick up',143000) on conflict do nothing;

with o as (
  insert into public.opd (nama, alamat)
  select 'Dinas Contoh ' || x, 'Jl. Contoh No. ' || g from unnest(array['Pendidikan','Kesehatan','Perhubungan','Pekerjaan Umum','Pertanian']) with ordinality as t(x, g)
  on conflict (nama) do update set alamat = excluded.alamat
  returning id
)
insert into public.kendaraan (nopol, opd_id, atas_nama, merk, jenis_kendaraan, tahun, tgl_akhir_pkb, bea_pkb_pok)
select 'KT ' || (1000 + g) || ' DM', (select id from o order by id offset g % 5 limit 1), 'Pegawai Contoh ' || g,
       (array['TOYOTA','HONDA','MITSUBISHI','SUZUKI'])[1 + g % 4],
       (array['MINIBUS','SEPEDA MOTOR','PICK UP','JEEP'])[1 + g % 4],
       2012 + g % 12, current_date + ((g * 37) % 700 - 350), 500000 + (g % 9) * 250000
from generate_series(1, 60) g
on conflict do nothing;

insert into public.transaksi_pembayaran (kendaraan_id, tgl_bayar, sumber, pkb_pokok, pkb_opsen_pok)
select id, tgl_akhir_pkb - 365 + 10, 'Demo', bea_pkb_pok, round(bea_pkb_pok * 0.66)
from public.kendaraan where tgl_akhir_pkb > current_date
on conflict do nothing;
