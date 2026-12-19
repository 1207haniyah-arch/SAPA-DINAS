/* ---------------- IMPORT E: riwayat penerbitan SPJT ---------------- */
document.getElementById('btn-import-riwayat-surat').addEventListener('click', async ()=>{
  const file = document.getElementById('file-riwayat-surat').files[0];
  const logBox = document.getElementById('log-riwayat-surat');
  logBox.classList.remove('hidden'); logBox.textContent = 'Membaca file...\n';
  if(!file){ logBox.textContent += 'Pilih file terlebih dahulu.'; return; }
  try{
    const rows = await readExcel(file);
    logBox.textContent += `${rows.length} baris ditemukan.\n`;
    let ok=0, fail=0;
    const validStatus = ['draft','dicetak','diserahkan','ditindaklanjuti'];
    for(const row of rows){
      const nopol = row['Nomor Polisi'] || row['nopol'];
      const nomorSurat = row['Nomor Surat'] || row['nomor_surat'];
      let status = (row['Status']||'draft').toString().trim().toLowerCase();
      if(!validStatus.includes(status)) status = 'draft';
      const tanggal = row['Tanggal'] || null;
      if(!nopol){ fail++; continue; }
      const { data: k } = await sb.from('kendaraan').select('id').eq('nopol_cleaned', nopol).maybeSingle();
      if(!k){ fail++; continue; }
      const field = { draft:'tgl_draft', dicetak:'tgl_cetak', diserahkan:'tgl_serah', ditindaklanjuti:'tgl_tindak_lanjut' }[status];
      const payload = { kendaraan_id: k.id, nomor_surat: nomorSurat, status_workflow: status, dibuat_oleh: currentUser?.id };
      if(field && tanggal) payload[field] = tanggal;
      await sb.from('surat_spjt').insert(payload);
      ok++;
    }
    logBox.textContent += `Selesai. Berhasil: ${ok}, gagal (nopol tidak ditemukan): ${fail}.`;
    toast('Import riwayat penerbitan selesai.', 'success');
  }catch(err){ logBox.textContent += 'Error: '+err.message; toast('Import gagal.', 'error'); }
});

/* ---------------- IMPORT F: konfirmasi nopol hold ---------------- */
document.getElementById('btn-import-konfirmasi-hold').addEventListener('click', async ()=>{
  const file = document.getElementById('file-konfirmasi-hold').files[0];
  const logBox = document.getElementById('log-konfirmasi-hold');
  logBox.classList.remove('hidden'); logBox.textContent = 'Membaca file...\n';
  if(!file){ logBox.textContent += 'Pilih file terlebih dahulu.'; return; }
  try{
    const rows = await readExcel(file);
    logBox.textContent += `${rows.length} baris ditemukan.\n`;
    let diterima=0, ditolak=0, belumDiisi=0, gagal=0;
    for(const row of rows){
      const nopol = (row['Nomor Polisi']||row['nopol']||'').toString().trim();
      const keputusan = (row['Keputusan']||'').toString().trim().toLowerCase();
      const opdNama = (row['OPD']||'').toString().trim();
      if(!nopol) continue;
      const cleaned = nopol.toUpperCase().replace(/\s+/g,' ');
      const { data: holdRow } = await sb.from('kendaraan_hold').select('*').eq('nopol_cleaned', cleaned).eq('status','pending').maybeSingle();
      if(!holdRow){ continue; } // sudah diputuskan sebelumnya / tidak ada di hold, lewati diam-diam

      if(keputusan.startsWith('terima')){
        if(!opdNama){ gagal++; logBox.textContent += `${nopol}: ditandai Terima tapi kolom OPD kosong, dilewati.\n`; continue; }
        const opdMap = await resolveOpdMapBulk([opdNama]);
        const opdId = opdMap[opdNama.toLowerCase()] || null;
        const { data: kInserted, error: insErr } = await sb.from('kendaraan').upsert({
          nopol: holdRow.nopol, nopol_cleaned: holdRow.nopol_cleaned, opd_id: opdId,
          tgl_akhir_pkb: holdRow.tgl_akhir_pkb, tgl_bayar_terakhir: holdRow.tgl_bayar
        }, { onConflict: 'nopol_cleaned' }).select('id').maybeSingle();
        if(insErr || !kInserted){ gagal++; logBox.textContent += `${nopol}: gagal membuat kendaraan (${insErr?.message||'?'}).\n`; continue; }
        if(holdRow.periode){
          await sb.from('transaksi_pembayaran').upsert({
            kendaraan_id: kInserted.id, periode: holdRow.periode, tgl_bayar: holdRow.tgl_bayar,
            pkb_pokok: holdRow.pkb_pokok, pkb_opsen_pok: holdRow.pkb_opsen_pok, bea_swdkllj_pok: holdRow.bea_swdkllj_pok
          }, { onConflict: 'kendaraan_id,periode' });
        }
        await sb.from('kendaraan_hold').update({ status:'diterima', opd_pilihan_nama: opdNama, diputuskan_at: new Date().toISOString() }).eq('id', holdRow.id);
        diterima++;
      } else if(keputusan.startsWith('tolak')){
        await sb.from('kendaraan_hold').update({ status:'ditolak', diputuskan_at: new Date().toISOString() }).eq('id', holdRow.id);
        ditolak++;
      } else {
        belumDiisi++;
      }
    }
    logBox.textContent += `Selesai. Diterima (ditambahkan ke master): ${diterima}, ditolak: ${ditolak}, belum diisi keputusannya: ${belumDiisi}, gagal: ${gagal}.`;
    toast('Import konfirmasi hold selesai.', 'success');
  }catch(err){ logBox.textContent += 'Error: '+err.message; toast('Import gagal.', 'error'); }
});

/* ---------------- EXPORT ---------------- */
async function fetchAllRows(buildQuery, pageSize=1000){
  let all = [];
  let from = 0;
  while(true){
    const { data, error } = await buildQuery().order('id').range(from, from+pageSize-1); // urut tetap per id: tanpa ini halaman bisa tumpang-tindih (baris dobel)
    if(error){ toast('Gagal mengambil data: '+error.message, 'error'); break; }
    all = all.concat(data||[]);
    if(!data || data.length < pageSize) break;
    from += pageSize;
  }
  return all;
}
function downloadXlsx(rows, filename){
  if(!rows || !rows.length){ toast('Tidak ada data untuk diekspor.', 'error'); return; }
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Data');
  XLSX.writeFile(wb, filename);
  toast('File diunduh.', 'success');
}
// Satu baris export LENGKAP: identitas kendaraan + OPD pengguna + pemilik + masa pajak/STNK + dasar hitung + rincian tagihan (pajak & PNBP).
function barisLengkap(r){
  const rp = (v)=> v==null ? 0 : Math.round(Number(v));
  return {
    'Nomor Polisi': r.nopol, 'Nopol Lama': r.nopol_lama||'', 'Nopol BPKAD': r.nopol_bpkad||'',
    'OPD Pengguna': r.opd?.nama||'', 'Nama Pemilik': r.pemilik||r.atas_nama||'', 'Kelompok': r.kelompok||'', 'Alamat': r.alamat||'',
    'Kode Jenis': r.kode_jenis||'', 'Kode Merk': r.kode_merk||'', 'Merek': r.merek||'', 'Tipe/Model': r.model||'', 'Warna': r.warna||'',
    'Tahun Rakit': r.tahun_rakitan||'', 'No Rangka': r.no_rangka||'', 'Status Kendaraan': r.status_kendaraan||'',
    'Awal STNK': r.tgl_awal_stnk||'', 'Akhir STNK': r.tgl_akhir_stnk||'',
    'Jatuh Tempo PKB (Akhir Masa Pajak)': r.tgl_akhir_pkb||'', 'Tanggal Bayar Terakhir': r.tgl_bayar_terakhir||'', 'Status Bayar': r.status_bayar||'',
    'Tahun Tunggakan': r.jumlah_tahun_tunggakan??0, 'Tahun Ditagih (termasuk tahun baru)': r.tahun_tagih??0,
    'NJKB': r.njkb||'', 'Bobot': r.bobot_njkb||'', 'DP PKB': r.dp_pkb||'', 'Sumber NJKB': r.sumber_njkb||'(belum cocok)',
    'Pokok PKB per Tahun': rp(r.pokok_thn),
    'Pokok PKB Tunggakan': rp(r.tunggakan_pokok), 'Pokok PKB Tahun Pajak Baru': rp(r.baru_pokok), 'Pokok PKB (Tunggakan + Tahun Baru)': rp(r.spjt_pokok), 'Denda PKB': rp(r.spjt_denda_pkb)-rp(r.tg_sanksi), 'Sanksi Administrasi': rp(r.tg_sanksi),
    'Opsen PKB': rp(r.spjt_opsen), 'Denda Opsen': rp(r.spjt_denda_opsen),
    'Golongan JR': r.jr_golongan||'', 'Uraian Golongan JR': r.jr_golongan_uraian||'', 'Asumsi JR': r.jr_asumsi||'', 'Kode Plat': r.kd_plat||'', 'CC': r.jumlah_cc||'',
    'SWDKLLJ + Kartu Dana': rp(r.spjt_swdkllj), 'Denda SWDKLLJ': rp(r.spjt_denda_jr), 'Total JR': rp(r.spjt_swdkllj)+rp(r.spjt_denda_jr),
    'Biaya STNK': rp(r.spjt_stnk), 'Biaya Plat': rp(r.spjt_plat),
    'Total Pajak (PKB+Denda+Sanksi+Opsen+Denda Opsen)': rp(r.spjt_pokok)+rp(r.spjt_denda_pkb)+rp(r.spjt_opsen)+rp(r.spjt_denda_opsen),
    'Total PNBP (JR+STNK+Plat)': rp(r.spjt_swdkllj)+rp(r.spjt_denda_jr)+rp(r.spjt_stnk)+rp(r.spjt_plat),
    'Program Pemutihan': r.pm_nama||'', 'Total Normal': rp(r.pm_id ? r.spjt_total_normal : r.spjt_total), 'Potongan Pemutihan': rp(r.pm_id ? r.potongan_total : 0),
    'Total Tagihan (setelah pemutihan)': rp(r.spjt_total)
  };
}
const SEL_LENGKAP = '*, opd(nama)';
async function exportMaster(){
  const data = await fetchAllRows(()=> sb.from('v_status_kendaraan').select(SEL_LENGKAP));
  downloadXlsx(data.map(barisLengkap), 'database_master.xlsx');
}
async function exportTransaksi(){
  const data = await fetchAllRows(()=> sb.from('transaksi_pembayaran').select('*, kendaraan(nopol, atas_nama, pemilik, alamat, merek, model, tahun_rakitan, no_rangka, opd(nama))').order('tgl_bayar', {ascending:false}));
  downloadXlsx(data.map(r=>({
    'Nomor Polisi': r.kendaraan?.nopol||'', 'OPD Pengguna': r.kendaraan?.opd?.nama||'', 'Nama Pemilik': r.kendaraan?.pemilik||r.kendaraan?.atas_nama||'',
    'Alamat': r.kendaraan?.alamat||'', 'Merek': r.kendaraan?.merek||'', 'Tipe/Model': r.kendaraan?.model||'', 'Tahun Rakit': r.kendaraan?.tahun_rakitan||'', 'No Rangka': r.kendaraan?.no_rangka||'',
    'Periode': r.periode, 'Tanggal Bayar': r.tgl_bayar,
    'Pokok PKB': r.pkb_pokok, 'Opsen': r.pkb_opsen_pok, 'SWDKLLJ': r.bea_swdkllj_pok
  })), 'data_transaksi.xlsx');
}
async function exportHasilSpjt(){
  const data = await fetchAllRows(()=> sb.from('v_status_kendaraan').select(SEL_LENGKAP).eq('status_bayar','Belum Bayar'));
  downloadXlsx(data.map(barisLengkap), 'hasil_spjt.xlsx');
}
async function exportByStatus(statusBayar, filenamePrefix){
  const data = await fetchAllRows(()=> sb.from('v_status_kendaraan').select(SEL_LENGKAP).eq('status_bayar', statusBayar));
  downloadXlsx(data.map(barisLengkap), filenamePrefix+'.xlsx');
}
async function exportLewatJatuhTempo(){
  const data = await fetchAllRows(()=> sb.from('v_status_kendaraan').select(SEL_LENGKAP).eq('status_bayar','Belum Bayar'));
  const now = new Date();
  downloadXlsx(data.map(r=>{
    const jt = new Date(r.tgl_akhir_pkb);
    const hariTelat = Math.max(0, Math.round((now - jt) / 86400000));
    return Object.assign({ 'Hari Keterlambatan': hariTelat }, barisLengkap(r));
  }), 'kendaraan_lewat_jatuh_tempo.xlsx');
}
async function exportPerubahanStatus(){
  const data = await fetchAllRows(()=> sb.from('kendaraan').select('nopol, status_kendaraan'));
  downloadXlsx(data.map(r=>({
    'Nomor Polisi': r.nopol, 'Status': r.status_kendaraan, 'Alasan': ''
  })), 'template_perubahan_status.xlsx');
}
async function exportRiwayatSurat(){
  const data = await fetchAllRows(()=> sb.from('surat_spjt').select('*, kendaraan(nopol)').order('created_at',{ascending:false}));
  downloadXlsx(data.map(r=>({
    'Nomor Polisi': r.kendaraan?.nopol||'', 'Jenis': r.jenis||'SPJT', 'Nomor Surat': r.nomor_surat||'', 'Status': r.status_workflow,
    'Tanggal Draft': r.tgl_draft, 'Tanggal Cetak': r.tgl_cetak, 'Tanggal Serah': r.tgl_serah, 'Tanggal Tindak Lanjut': r.tgl_tindak_lanjut
  })), 'riwayat_penerbitan_spjt.xlsx');
}
async function exportNopolHold(){
  const data = await fetchAllRows(()=> sb.from('kendaraan_hold').select('*').eq('status','pending').order('created_at'));
  downloadXlsx(data.map(r=>({
    'Nomor Polisi': r.nopol, 'Kode Plat': r.kd_plat||'', 'Periode Ditemukan': r.periode||'',
    'Pokok PKB': r.pkb_pokok||'', 'Opsen PKB': r.pkb_opsen_pok||'', 'SWDKLLJ': r.bea_swdkllj_pok||'',
    'Tanggal Ditemukan': r.created_at ? r.created_at.slice(0,10) : '',
    'Keputusan': '', 'OPD': ''
  })), 'nopol_hold_untuk_diputuskan.xlsx');
}
