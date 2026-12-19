/* ---------------- IMPORT C: perubahan status ---------------- */
/* ---------------- IMPORT C: perubahan status + balasan OPD (format bebas) ---------------- */
// Membaca Excel dengan susunan apa pun selama ada kolom nopol. Judul kolom dicari otomatis (boleh bukan di baris pertama,
// boleh dua baris judul seperti "Status Kendaraan" > Baik / Rusak / Rusak Berat). Ada kolom No Rangka -> identitas dicocokkan.
const normTeks = (v)=> (v==null?'':String(v)).toLowerCase().replace(/\s+/g,' ').trim();
const adaTanda = (v)=> { const t = normTeks(v); return !!t && !['-','0','tidak','no'].includes(t); };
function bacaLampiranStatus(buf){
  const wb = XLSX.read(buf, { type:'array', cellDates:true });
  let terbaik = null;
  for(const nm of wb.SheetNames){
    const m = XLSX.utils.sheet_to_json(wb.Sheets[nm], { header:1, defval:null, raw:true });
    const hi = m.findIndex(r=> r && r.some(c=> /^(no\.?\s*polisi|nomor\s*polisi|nopol)$/i.test(normTeks(c))));
    if(hi < 0) continue;
    const data = m.slice(hi+1).filter(r=> r && r.some(c=> c!=null && String(c).trim()!==''));
    if(!terbaik || data.length > terbaik.data.length) terbaik = { m, hi, nama:nm, data };
  }
  if(!terbaik) throw new Error('Kolom Nopol / Nomor Polisi tidak ditemukan di file ini.');
  const { m, hi } = terbaik;
  const h1 = m[hi].map(normTeks), h2 = (m[hi+1]||[]).map(normTeks);
  const cari = (re, baris)=> baris.findIndex(c=> re.test(c));
  const col = {
    nopol: cari(/^(no\.?\s*polisi|nomor\s*polisi|nopol)$/, h1),
    nama: cari(/nama|pemilik|atas\s*nama|instansi|opd/, h1),
    rangka: cari(/rangka|chasis|chassis|vin/, h1),
    status: cari(/^status( kendaraan)?$/, h1),
    alasan: cari(/alasan/, h1),
    ket: cari(/keterangan|ket\.?$|catatan/, h1),
  };
  // sub-judul Baik / Rusak / Rusak Berat (baris di bawah judul), atau langsung sebagai judul
  let subBaris = h2.some(c=> /^(baik|rusak|rusak berat)$/.test(c)) ? h2 : h1;
  const baik = cari(/^baik$/, subBaris), rusak = cari(/^rusak$/, subBaris), berat = cari(/^rusak berat$/, subBaris);
  const awal = (subBaris === h2) ? hi+2 : hi+1;
  const baris = [];
  for(let i=awal;i<m.length;i++){
    const r = m[i]; if(!r) continue;
    const v = (c)=> c>=0 ? r[c] : null;
    const nopol = v(col.nopol); if(!nopol || !/[A-Za-z]/.test(String(nopol)) || /^jumlah/i.test(String(nopol).trim())) continue;
    baris.push({ nopol: rapikanNopol(nopol), nama: v(col.nama), rangka: v(col.rangka), statusTeks: v(col.status), alasan: v(col.alasan), ket: v(col.ket),
      baik: adaTanda(v(baik)), rusak: adaTanda(v(rusak)), berat: adaTanda(v(berat)) });
  }
  return { baris, lembar: terbaik.nama, kolom: col };
}
// Tentukan jenis temuan dari tanda centang + keterangan.
function klasifikasiStatus(b){
  const teks = normTeks([b.statusTeks, b.alasan, b.ket].filter(x=>x!=null&&x!=='').join(' | '));
  const st = normTeks(b.statusTeks);
  if(/tidak\s+(ada|pernah|tercatat|terdaftar|dimiliki|memiliki|punya)|bukan\s+(milik|aset)/.test(teks)) return { jenis:'tidak_pernah', teks };
  if(/lelang/.test(teks) || st==='lelang') return { jenis:'lelang', teks };
  if(/tidak\s+ditemukan|tdk\s+ditemukan|tidak\s+diketahui\s+keberadaan|hilang/.test(teks) || st==='tidak_ditemukan') return { jenis:'tidak_ditemukan', teks };
  if(/pindah|mutasi|dialihkan|dialihkelolakan|dipakai oleh|dikelola oleh|serah\s*terima|hibah/.test(teks)) return { jenis:'pindah', teks };
  if(b.rusak || b.berat || /rusak|dihapus|penghapusan|hapus/.test(teks) || st==='rusak') return { jenis:'rusak', teks, berat: b.berat || /rusak berat/.test(teks) };
  if(st==='aktif' || b.baik) return { jenis:'aktif', teks };
  return { jenis:'abaikan', teks };
}
const NAMA_JENIS_RIWAYAT = { tanggal_bayar_berubah:'Tanggal bayar berubah', nopol_berubah:'Nopol berubah', nopol_dihapus:'Nopol dihapus', tidak_pernah_dimiliki:'Tidak pernah dimiliki', pindah_opd:'Pindah OPD (belum jelas tujuan)' };
function cocokOpdDariTeks(teks, daftarOpd){
  const m = teks.match(/(?:pindah|mutasi|dialihkan|diserahkan|dipakai oleh|dikelola oleh|hibah)\s*(?:ke|kepada|oleh)?\s*(.+)$/);
  const sasaran = normTeks(m ? m[1] : teks).replace(/[^a-z0-9 ]/g,' ').replace(/\s+/g,' ').trim();
  if(sasaran.length < 3) return null;
  const kata = sasaran.split(' ').filter(w=> w.length>2 && !['dinas','kota','samarinda','pemkot','pemerintah','badan','kantor','uptd'].includes(w));
  let best = null, skor = 0;
  daftarOpd.forEach(o=>{
    const n = normTeks(o.nama).replace(/[^a-z0-9 ]/g,' ').replace(/\s+/g,' ');
    let s = n.includes(sasaran) || sasaran.includes(n) ? 10 : 0;
    if(kata.length){ const cocok = kata.filter(w=> n.includes(w)).length; if(cocok === kata.length) s = Math.max(s, 5+cocok); }
    if(s > skor){ skor = s; best = o; }
  });
  return skor >= 6 ? best : null;
}
document.getElementById('btn-import-status').addEventListener('click', async ()=>{
  const file = document.getElementById('file-status').files[0];
  const logBox = document.getElementById('log-status');
  logBox.classList.remove('hidden'); logBox.textContent = 'Membaca file...\n';
  if(!file){ logBox.textContent += 'Pilih file terlebih dahulu.'; return; }
  try{
    const buf = await file.arrayBuffer();
    const { baris, lembar, kolom } = bacaLampiranStatus(buf);
    logBox.textContent += `Lembar "${lembar}": ${baris.length} baris berisi nopol. Kolom terbaca — rangka: ${kolom.rangka>=0?'ya':'tidak ada'}, keterangan: ${kolom.ket>=0?'ya':'tidak ada'}.\n`;
    // cari kendaraan di database (nopol persis, atau tanpa strip bila tidak ketemu)
    const kunci = [...new Set(baris.flatMap(b=> [b.nopol, b.nopol.replace(/-/g,'').replace(/\s+/g,' ')]))];
    const ada = new Map();
    for(let i=0;i<kunci.length;i+=200){
      const { data } = await sb.from('kendaraan').select('id, nopol, nopol_cleaned, no_rangka, status_kendaraan, opd_id, atas_nama, opd(nama)').in('nopol_cleaned', kunci.slice(i,i+200));
      (data||[]).forEach(k=> ada.set(k.nopol_cleaned, k));
    }
    const { data: opdList } = await sb.from('opd').select('id, nama');
    const hasil = { rusak:[], lelang:[], tidak_ditemukan:[], pindah:[], pindahTakJelas:[], tidak_pernah:[], aktif:0, sama:0, abaikan:0, tidakAda:[], identitasBeda:[], gagal:0 };
    const { data: sudahTP } = await sb.from('riwayat_kendaraan').select('kendaraan_id').eq('jenis','tidak_pernah_dimiliki');
    const tpAda = new Set((sudahTP||[]).map(r=>r.kendaraan_id));
    const riwayatBaru = [];
    for(const b of baris){
      const k = ada.get(b.nopol) || ada.get(b.nopol.replace(/-/g,'').replace(/\s+/g,' '));
      if(!k){ hasil.tidakAda.push(b.nopol); continue; }
      if(b.rangka){ const c = cekRangka(k.no_rangka, b.rangka); if(c==='beda'){ hasil.identitasBeda.push(`${b.nopol} (rangka file ${b.rangka} ≠ database ${k.no_rangka})`); continue; } }
      const kls = klasifikasiStatus(b);
      const alasan = [kls.berat?'Rusak berat':null, (b.ket||b.alasan||'').toString().trim()||null, 'sumber: '+file.name].filter(Boolean).join(' — ');
      if(kls.jenis==='abaikan'){ hasil.abaikan++; continue; }
      if(kls.jenis==='aktif'){ hasil.aktif++; continue; }
      if(kls.jenis==='tidak_pernah'){
        if(tpAda.has(k.id)){ hasil.sama++; continue; }
        riwayatBaru.push({ kendaraan_id:k.id, opd_id:k.opd_id||null, nopol:k.nopol, jenis:'tidak_pernah_dimiliki', keterangan:`OPD menyatakan kendaraan tidak pernah dimiliki: ${(b.ket||b.alasan||b.statusTeks||'').toString().trim()}`, detail:{ file:file.name, keterangan:(b.ket||'')||null, nama_di_lampiran:b.nama||null, no_rangka_lampiran:b.rangka||null }, sumber:'import_status', oleh: currentUser?.id||null });
        tpAda.add(k.id); hasil.tidak_pernah.push(`${k.nopol} (${k.opd?.nama||'-'})`); continue;
      }
      if(kls.jenis==='pindah'){
        const tujuan = cocokOpdDariTeks(kls.teks, opdList||[]);
        if(tujuan && tujuan.id !== k.opd_id){
          const { error } = await sb.from('kendaraan').update({ opd_id: tujuan.id }).eq('id', k.id);
          if(error){ hasil.gagal++; continue; }
          await sb.from('riwayat_mutasi').insert({ kendaraan_id:k.id, opd_asal_id:k.opd_id||null, opd_tujuan_id:tujuan.id, oleh: currentUser?.id });
          hasil.pindah.push(`${k.nopol}: ${k.opd?.nama||'-'} → ${tujuan.nama}`);
        } else {
          riwayatBaru.push({ kendaraan_id:k.id, opd_id:k.opd_id||null, nopol:k.nopol, jenis:'pindah_opd', keterangan:`Disebut pindah OPD di lampiran: ${(b.ket||b.alasan||'').toString().trim()}`, detail:{ file:file.name }, sumber:'import_status', oleh: currentUser?.id||null });
          hasil.pindahTakJelas.push(`${k.nopol}: "${(b.ket||b.alasan||'').toString().trim()}"`);
        }
        continue;
      }
      // rusak / lelang
      const baru = kls.jenis;
      if(k.status_kendaraan === baru){ hasil.sama++; continue; }
      const { error } = await sb.from('kendaraan').update({ status_kendaraan: baru }).eq('id', k.id);
      if(error){ hasil.gagal++; continue; }
      await sb.from('riwayat_status').insert({ kendaraan_id:k.id, status_lama:k.status_kendaraan, status_baru:baru, oleh: currentUser?.id, alasan });
      hasil[baru].push(k.nopol);
    }
    if(riwayatBaru.length){
      const { error } = await sb.from('riwayat_kendaraan').insert(riwayatBaru);
      if(error) logBox.textContent += `PERINGATAN: riwayat tidak tersimpan (${error.message}). Jalankan sapa_dinas_riwayat_kendaraan.sql.\n`;
    }
    const baris2 = (judul, arr)=> arr.length ? `\n${judul} (${arr.length}):\n  ${arr.join('\n  ')}\n` : '';
    logBox.textContent += `\nRINGKASAN\n- Rusak/dihapus: ${hasil.rusak.length}\n- Lelang: ${hasil.lelang.length}\n- Tidak ditemukan: ${hasil.tidak_ditemukan.length}\n- Pindah OPD: ${hasil.pindah.length} (tujuan tidak jelas: ${hasil.pindahTakJelas.length})\n- Tidak pernah dimiliki (dicatat di riwayat): ${hasil.tidak_pernah.length}\n- Kondisi baik / tanpa perubahan: ${hasil.aktif+hasil.abaikan}\n- Sudah sama sebelumnya: ${hasil.sama}\n- Nopol tidak ada di aplikasi: ${hasil.tidakAda.length}\n- Identitas (No Rangka) tidak cocok: ${hasil.identitasBeda.length}\n- Gagal simpan: ${hasil.gagal}\n`;
    logBox.textContent += baris2('Rusak/dihapus', hasil.rusak) + baris2('Lelang', hasil.lelang) + baris2('Tidak ditemukan', hasil.tidak_ditemukan) + baris2('Pindah OPD', hasil.pindah) + baris2('Pindah OPD, tujuan tidak jelas (dicatat saja)', hasil.pindahTakJelas) + baris2('Tidak pernah dimiliki', hasil.tidak_pernah) + baris2('Nopol tidak ada di aplikasi', hasil.tidakAda) + baris2('Identitas tidak cocok (dilewati)', hasil.identitasBeda);
    logAudit('import_status_lampiran', 'kendaraan', null, { file:file.name, rusak:hasil.rusak.length, lelang:hasil.lelang.length, pindah:hasil.pindah.length, tidak_pernah:hasil.tidak_pernah.length });
    toast('Import perubahan status selesai.', 'success');
  }catch(err){ logBox.textContent += 'Error: '+err.message; toast('Import gagal.', 'error'); }
});
// Export kendaraan yang dinyatakan OPD tidak pernah dimiliki, dikelompokkan per OPD, untuk konfirmasi ke BPKAD.
async function exportTidakPernahDimiliki(){
  const rw = await fetchAllRows(()=> sb.from('riwayat_kendaraan').select('kendaraan_id, nopol, opd_id, keterangan, detail, tanggal, opd(nama)').eq('jenis','tidak_pernah_dimiliki').order('tanggal',{ascending:false}));
  if(!rw.length){ toast('Belum ada kendaraan yang tercatat tidak pernah dimiliki.', 'error'); return; }
  const ids = [...new Set(rw.map(r=>r.kendaraan_id).filter(Boolean))];
  const kmap = new Map();
  for(let i=0;i<ids.length;i+=200){
    const { data } = await sb.from('kendaraan').select('*, opd(nama)').in('id', ids.slice(i,i+200));
    (data||[]).forEach(k=> kmap.set(k.id, k));
  }
  const dipakai = new Set(); const rows = [];
  rw.forEach(r=>{
    if(dipakai.has(r.kendaraan_id)) return; dipakai.add(r.kendaraan_id);
    const k = kmap.get(r.kendaraan_id) || {};
    rows.push({
      'OPD': k.opd?.nama || r.opd?.nama || '', 'Nomor Polisi': k.nopol || r.nopol || '', 'Nopol Lama': k.nopol_lama||'', 'Nopol BPKAD': k.nopol_bpkad||'',
      'Nama Pemilik (Samsat)': k.pemilik || k.atas_nama || r.detail?.nama_di_lampiran || '', 'Kelompok': k.kelompok||'', 'Alamat': k.alamat||'',
      'Kode Jenis': k.kode_jenis||'', 'Merek': k.merek||'', 'Tipe/Model': k.model||'', 'Warna': k.warna||'', 'Tahun Rakit': k.tahun_rakitan||'',
      'No Rangka': k.no_rangka || r.detail?.no_rangka_lampiran || '', 'No Mesin': k.no_mesin||'', 'CC': k.jumlah_cc||'',
      'Jatuh Tempo PKB': k.tgl_akhir_pkb||'', 'Keterangan dari OPD': r.detail?.keterangan || r.keterangan || '', 'Tanggal Dicatat': String(r.tanggal||'').slice(0,10),
      'Sumber Lampiran': r.detail?.file || '', 'Konfirmasi BPKAD': ''
    });
  });
  rows.sort((a,b)=> a['OPD'].localeCompare(b['OPD']) || a['Nomor Polisi'].localeCompare(b['Nomor Polisi']));
  const rekap = {}; rows.forEach(r=> rekap[r['OPD']||'(tanpa OPD)'] = (rekap[r['OPD']||'(tanpa OPD)']||0)+1);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Daftar kendaraan');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(Object.entries(rekap).map(([o,n])=>({ 'OPD':o, 'Jumlah kendaraan':n }))), 'Rekap per OPD');
  XLSX.writeFile(wb, 'kendaraan_tidak_pernah_dimiliki.xlsx');
  toast(`${rows.length} kendaraan diekspor.`, 'success');
}
