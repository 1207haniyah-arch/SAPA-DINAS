/* ==== SURAT:END ==== */

/* ---------------- IMPORT ---------------- */
// Nama kolom dari Excel kadang membawa spasi di depan/belakang (mis. ' bea_pkb_pok ' bila sel header
// berformat angka). Dirapikan supaya row['bea_pkb_pok'] selalu ketemu.
function trimKeys(rows){
  // Judul kolom dump Samsat bisa "NO POLISI" / "no_polisi": keduanya disamakan ke huruf kecil bergaris bawah.
  const alias = { tgl_awal_stnk:'tg_awal_stnk', tgl_akhir_stnk:'tg_akhir_stnk', pkb_opsen:'pkb_opsen_pok', cc:'jumlah_cc', chasis:'no_rangka', mesin:'no_mesin' };
  return rows.map(r=>{ const o={}; for(const k in r){ const t=String(k).trim(); o[t]=r[k]; const n=t.toLowerCase().replace(/\s+/g,'_'); if(!(n in o)) o[n]=r[k]; const a=alias[n]; if(a && !(a in o)) o[a]=r[k]; } return o; });
}
function readExcel(file){
  return new Promise((resolve, reject)=>{
    const reader = new FileReader();
    reader.onload = (e)=>{
      try{
        const wb = XLSX.read(e.target.result, {type:'binary', cellDates:true});
        // Pakai sheet bernama "master" kalau ada; kalau tidak, pakai sheet yang paling banyak
        // barisnya (bukan sekadar sheet pertama, yang bisa saja kosong/sampul/pivot).
        const namaMaster = wb.SheetNames.find(n=>n.toLowerCase().includes('master'));
        if(namaMaster){ resolve(trimKeys(XLSX.utils.sheet_to_json(wb.Sheets[namaMaster], {defval:null}))); return; }
        let best = [];
        wb.SheetNames.forEach(n=>{
          const r = XLSX.utils.sheet_to_json(wb.Sheets[n], {defval:null});
          if(r.length > best.length) best = r;
        });
        resolve(trimKeys(best));
      }catch(err){ reject(err); }
    };
    reader.onerror = reject;
    reader.readAsBinaryString(file);
  });
}
async function getOrCreateOpd(nama){
  if(!nama) return null;
  let found = opdList.find(o=>o.nama.trim().toLowerCase()===nama.trim().toLowerCase());
  if(found) return found.id;
  const { data, error } = await sb.from('opd').insert({ nama: nama.trim() }).select().single();
  if(error) return null;
  opdList.push(data);
  return data.id;
}
document.getElementById('btn-import-master').addEventListener('click', async ()=>{
  const file = document.getElementById('file-master').files[0];
  const logBox = document.getElementById('log-master');
  logBox.classList.remove('hidden'); logBox.textContent = 'Membaca file…\n';
  if(!file){ logBox.textContent += 'Pilih file terlebih dahulu.'; return; }
  try{
    const rows = await readExcel(file);
    logBox.textContent += `${rows.length} baris ditemukan. Menyiapkan data OPD…\n`;
    const instansiNames = rows.map(r=> (r['Instansi (Dinormalisasi)'] || r['Standardized Instansi'] || '').toString().trim()).filter(Boolean);
    const opdMap = await resolveOpdMapBulk(instansiNames);
    logBox.textContent += `Mengunggah ke database dalam beberapa kelompok…\n`;
    const payloadMap = new Map();
    let skipped = 0;
    for(const row of rows){
      const nopol = row['No Polisi'] || row['Nomor Polisi'] || row['nomor_polisi'];
      if(!nopol){ skipped++; continue; }
      const cleaned = nopol.toString().trim().toUpperCase().replace(/\s+/g,' ');
      const instansi = (row['Instansi (Dinormalisasi)'] || row['Standardized Instansi'] || '').toString().trim();
      payloadMap.set(cleaned, {
        nopol: nopol, nopol_cleaned: cleaned, opd_id: opdMap[instansi.toLowerCase()] || null,
        alamat: row['Alamat'] || null,
        kode_jenis: row['Kode Jenis'] || null,
        merek: row['Merek'] || null,
        model: row['Model'] || null,
        warna: row['Warna'] || null,
        tahun_rakitan: row['Tahun Rakitan'] ? String(row['Tahun Rakitan']) : null,
        jenis_kendaraan: row['Kategori (R2/R4)'] || null,
        sumber_data: row['Sumber Data'] || null,
        opd_pengguna_kib: row['OPD Pengguna (dari KIB)'] || null,
        status_pencocokan_kib: row['Status Pencocokan KIB'] || null,
        jumlah_pkb: row['PKB Pokok'] || row['Jumlah PKB'] || null,
        tgl_akhir_pkb: row['Akhir Masa PKB'] || row['tg_akhir_pkb'] || null
      });
    }
    const payload = [...payloadMap.values()];
    const duplikat = rows.length - skipped - payload.length;
    let ok=0, fail=0;
    const CHUNK = 500;
    for(let i=0;i<payload.length;i+=CHUNK){
      const chunk = payload.slice(i, i+CHUNK);
      const { error } = await sb.from('kendaraan').upsert(chunk, { onConflict: 'nopol_cleaned' });
      if(error){ fail += chunk.length; logBox.textContent += `Kelompok ${i/CHUNK+1}: ${error.message}\n`; }
      else { ok += chunk.length; logBox.textContent += `Kelompok ${i/CHUNK+1} selesai (${ok}/${payload.length}).\n`; }
    }
    logBox.textContent += `Selesai. Berhasil: ${ok}, gagal: ${fail}, dilewati (tanpa nopol): ${skipped}, digabung karena nopol sama: ${duplikat}.`;
    toast('Import master selesai.', 'success');
  }catch(err){ logBox.textContent += 'Error: '+err.message; toast('Import gagal.', 'error'); }
});
async function resolveOpdMapBulk(names){
  const unique = [...new Set(names.map(n=>n.trim()).filter(Boolean))];
  const { data: existing } = await sb.from('opd').select('id, nama');
  const map = {};
  (existing||[]).forEach(o=> map[o.nama.toLowerCase()] = o.id);
  const toCreate = unique.filter(n=> !map[n.toLowerCase()]);
  if(toCreate.length){
    const { data: created, error } = await sb.from('opd').insert(toCreate.map(n=>({ nama: n }))).select();
    if(!error && created) created.forEach(o=> map[o.nama.toLowerCase()] = o.id);
  }
  const { data: refreshed } = await sb.from('opd').select('id, nama');
  opdList = refreshed || [];
  document.getElementById('mutasi-opd-select').innerHTML = opdList.map(o=>`<option value="${o.id}">${o.nama}</option>`).join('');
  return map;
}

/* ---------------- IMPORT MASTER LENGKAP (FORMAT BPKAD) ---------------- */
function readExcelPositional(file){
  return new Promise((resolve, reject)=>{
    const reader = new FileReader();
    reader.onload = (e)=>{
      try{
        const wb = XLSX.read(e.target.result, {type:'binary', cellDates:true});
        const sheetName = wb.SheetNames.find(n=> !n.toLowerCase().includes('pivot')) || wb.SheetNames[0];
        const sheet = wb.Sheets[sheetName];
        const rows = XLSX.utils.sheet_to_json(sheet, {header:1, defval:null});
        const body = rows.slice(1); body.header = (rows[0]||[]).map(h=> (h==null?'':String(h)).trim().toLowerCase()); resolve(body);
      }catch(err){ reject(err); }
    };
    reader.onerror = reject;
    reader.readAsBinaryString(file);
  });
}
// ---- Penyaringan berdasarkan No Rangka (SAMSAT vs MERAH) ----
function normRangka(v){ return (v==null?'':String(v)).toUpperCase().replace(/[^A-Z0-9]/g,''); }
function jarakEdit(a,b,mx){
  if(Math.abs(a.length-b.length)>mx) return mx+1;
  let prev=[...Array(b.length+1).keys()];
  for(let i=1;i<=a.length;i++){
    const cur=[i];
    for(let j=1;j<=b.length;j++) cur.push(Math.min(prev[j]+1, cur[j-1]+1, prev[j-1]+(a[i-1]===b[j-1]?0:1)));
    prev=cur;
  }
  return prev[b.length];
}
// 'sama' | 'mirip' (beda 1-2 karakter, salah tulis 5/S, 1/I, 0/O dst) | 'kosong' | 'beda'
function cekRangka(samsat, merah){
  const a=normRangka(samsat), b=normRangka(merah);
  if(!a || !b) return 'kosong';
  if(a===b) return 'sama';
  if(Math.min(a.length,b.length)>=8 && jarakEdit(a,b,2)<=2) return 'mirip';
  return 'beda';
}
// Nopol: sama persis dengan kolom A (Nopol Baru), hanya spasi ganda dirapikan; tanda strip ("KTB- 4307") DIPERTAHANKAN
function rapikanNopol(v){
  return v.toString().trim().toUpperCase().replace(/\s+/g,' ');
}
function excelDateToIso(val){
  if(!val) return null;
  if(val instanceof Date){
    if(isNaN(val)) return null;
    // SheetJS memberi tengah malam LOKAL dikurangi ~36 detik; toISOString() (UTC) akan mundur sehari
    // di zona WITA. Geser 10 menit lalu baca komponen tanggal LOKAL.
    const d = new Date(val.getTime() + 10*60*1000);
    return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
  }
  if(typeof val === 'number'){
    const d = new Date(Math.round((val - 25569) * 86400 * 1000));
    return isNaN(d) ? null : d.toISOString().slice(0,10);
  }
  if(typeof val === 'string'){
    const d = new Date(val);
    return isNaN(d) ? null : d.toISOString().slice(0,10);
  }
  return null;
}
function bumpYearUntilFuture(isoStr){
  if(!isoStr) return isoStr;
  let d = new Date(isoStr+'T00:00:00Z');
  if(isNaN(d)) return isoStr;
  const today = new Date(new Date().toISOString().slice(0,10)+'T00:00:00Z');
  let guard = 0;
  while(d < today && guard < 20){
    d = new Date(Date.UTC(d.getUTCFullYear()+1, d.getUTCMonth(), d.getUTCDate()));
    guard++;
  }
  return d.toISOString().slice(0,10);
}
document.getElementById('btn-import-master-bpkad').addEventListener('click', async ()=>{
  const file = document.getElementById('file-master-bpkad').files[0];
  const logBox = document.getElementById('log-master-bpkad');
  logBox.classList.remove('hidden'); logBox.textContent = 'Membaca file…\n';
  if(!file){ logBox.textContent += 'Pilih file terlebih dahulu.'; return; }
  try{
    const rows = await readExcelPositional(file);
    logBox.textContent += `[v2026-10-27c] ${rows.length} baris ditemukan. Memilah data…\n`;

    // Posisi kolom dicari dari judul kolom (cadangan: urutan file FINAL_PKB_PEMKOT terbaru).
    const H = rows.header || [];
    const ci = (nama, fb)=>{ const i = H.indexOf(nama); return i>=0 ? i : fb; };
    const C = {
      rS: ci('no rangka samsat',12), rM: ci('no rangka merah',13), tahun: ci('tahun rakit',15),
      awalStnk: ci('awal stnk',16), akhirStnk: ci('akhir stnk',17), akhirPkb: ci('akhir pkb',19),
      pokok: ci('pokok pkb',20), opsen: ci('opsen pkb',21), swd: ci('swdkllj',22), stnk: ci('stnk',23), plat: ci('plat',24),
      beaPok: ci('bea_pkb_pok',25), beaTgk1: ci('bea_pkb_tgk1',27), beaTgk2: ci('bea_pkb_tgk2',29),
      beaTgk3: ci('bea_pkb_tgk3',30), beaTgk4: ci('bea_pkb_tgk4',31)
    };
    const isTidakKetemu = (row)=>{
      const kelompok = (row[5]||'').toString().trim().toLowerCase();
      const pemilik = (row[3]||'').toString().trim().toLowerCase();
      return kelompok === 'tidak ketemu' || pemilik === 'tidak ketemu';
    };
    const adaNopol = rows.filter(r=> r && r[0]);
    // Hanya kendaraan yang No Rangka SAMSAT = No Rangka MERAH (atau beda 1-2 karakter) yang dimasukkan.
    const rekapRangka = { sama:0, mirip:0, beda:0, kosong:0 };
    const dikeluarkanRows = [];
    const validRows = [];
    const tidakKetemuRows = [];
    for(const r of adaNopol){
      if(isTidakKetemu(r)){ tidakKetemuRows.push(r); continue; }
      const hasil = cekRangka(r[C.rS], r[C.rM]);
      rekapRangka[hasil]++;
      if(hasil==='sama' || hasil==='mirip') validRows.push(r); else dikeluarkanRows.push(r);
    }
    const nBea = validRows.filter(r=> typeof r[C.beaPok]==='number' && r[C.beaPok]>0).length;
    logBox.textContent += `Kolom pokok per tahun (bea_pkb_pok) terbaca di ${nBea} dari ${validRows.length} baris.\n`;
    logBox.textContent += `Cek No Rangka: sama ${rekapRangka.sama}, mirip (beda 1-2 karakter) ${rekapRangka.mirip}, benar-benar beda ${rekapRangka.beda}, salah satu kosong ${rekapRangka.kosong}. "Tidak ketemu": ${tidakKetemuRows.length}. Yang dimasukkan: ${validRows.length}.\n`;
    const tidakKetemuNopols = [...new Set([...tidakKetemuRows, ...dikeluarkanRows].map(r=> rapikanNopol(r[0])))];

    if(tidakKetemuNopols.length){
      logBox.textContent += `${tidakKetemuNopols.length} nomor polisi "Tidak Ketemu" / No Rangka beda — kalau sudah ada di database akan langsung dihapus permanen beserta riwayat surat dan transaksinya.\n`;
    }

    const instansiNames = validRows.map(r=> (r[4]||'').toString().trim()).filter(Boolean);
    logBox.textContent += `Menyiapkan data OPD…\n`;
    const opdMap = await resolveOpdMapBulk(instansiNames);

    logBox.textContent += `Memeriksa nominal PKB yang sudah tersimpan sebelumnya…\n`;
    const allCleaned = [...new Set(validRows.map(r=> rapikanNopol(r[0])))];
    const existingPkbMap = {};
    const existingJrMap = {};
    const CHUNK_LOOKUP = 300;
    for(let i=0;i<allCleaned.length;i+=CHUNK_LOOKUP){
      const batch = allCleaned.slice(i, i+CHUNK_LOOKUP);
      const { data: existing } = await sb.from('kendaraan').select('nopol_cleaned, jumlah_pkb, jumlah_cc, kd_plat, jr_golongan_manual').in('nopol_cleaned', batch);
      (existing||[]).forEach(e=>{ if(e.jumlah_pkb != null) existingPkbMap[e.nopol_cleaned] = e.jumlah_pkb; existingJrMap[e.nopol_cleaned] = { cc:e.jumlah_cc, plat:e.kd_plat, man:e.jr_golongan_manual }; });
    }

    logBox.textContent += `Mengunggah ke database dalam beberapa kelompok…\n`;
    const payloadMap = new Map();
    let hidupCount=0, hidupDiperbaruiCount=0, hidupNominalDipertahankanCount=0, akanJatuhTempoCount=0, tunggakanCount=0, dataLainCount=0;
    const todayIso = new Date().toISOString().slice(0,10);
    for(const row of validRows){
      const cleaned = rapikanNopol(row[0]);
      const nopol = cleaned;
      const instansi = (row[4]||'').toString().trim();
      const pokokRaw = row[C.pokok];
      let jumlah_pkb = null, catatan_pkb = null;
      if(typeof pokokRaw === 'number' && pokokRaw > 0){
        jumlah_pkb = pokokRaw;
      } else if(typeof pokokRaw === 'string' && pokokRaw.trim()){
        const trimmed = pokokRaw.trim();
        const asNum = Number(trimmed.replace(/,/g,''));
        if(!isNaN(asNum) && asNum > 0){ jumlah_pkb = asNum; }
        else { catatan_pkb = trimmed; }
      }
      let tglAkhirPkb = excelDateToIso(row[C.akhirPkb]);
      const isHidup = catatan_pkb && catatan_pkb.toLowerCase()==='hidup';
      if(isHidup){
        hidupCount++;
        // Pokok PKB "HIDUP" berarti kendaraan sebenarnya masih berlaku, tapi
        // tanggal akhir PKB di data BPKAD kadang masih siklus lama (sudah lewat).
        // Geser ke siklus tahunan berikutnya sampai jadi tanggal masa depan.
        if(tglAkhirPkb && tglAkhirPkb < todayIso){
          const geser = bumpYearUntilFuture(tglAkhirPkb);
          if(geser !== tglAkhirPkb){ tglAkhirPkb = geser; hidupDiperbaruiCount++; }
        }
        // Kolom "Pokok PKB" berisi teks HIDUP, jadi nominalnya diambil dari kolom
        // bea_pkb_pok + bea_pkb_tgk1..4 (indeks 23, 25, 27, 28, 29), dijumlahkan.
        // Kalau semuanya kosong, baru pertahankan nominal lama dari database.
        const dariBea = [C.beaPok,C.beaTgk1,C.beaTgk2,C.beaTgk3,C.beaTgk4].map(i=> row[i]).filter(v=> typeof v==='number').reduce((a,b)=>a+b, 0);
        if(dariBea > 0){ jumlah_pkb = dariBea; }
        else if(existingPkbMap[cleaned] != null){ jumlah_pkb = existingPkbMap[cleaned]; hidupNominalDipertahankanCount++; }
      } else if(jumlah_pkb && tglAkhirPkb){
        if(tglAkhirPkb >= todayIso) akanJatuhTempoCount++;
        else tunggakanCount++;
      } else dataLainCount++;

      payloadMap.set(cleaned, {
        nopol: nopol, nopol_cleaned: cleaned, opd_id: opdMap[instansi.toLowerCase()] || null,
        atas_nama: row[3] || null,
        pemilik: row[3] || null,
        kelompok: row[5] || null,
        alamat: row[6] || null,
        kode_jenis: row[7] || null,
        merek: row[9] || null,
        model: row[10] || null,
        warna: row[11] || null,
        no_rangka: row[C.rS] || null,
        tahun_rakitan: row[C.tahun] ? String(Math.trunc(row[C.tahun])) : null,
        nopol_lama: (row[1] && row[1] !== 0) ? String(row[1]) : null,
        nopol_bpkad: row[2] || null,
        kode_merk: row[8] ? String(row[8]).trim().toUpperCase() : null,
        jumlah_pkb: jumlah_pkb,
        // Opsen: pakai kolom Opsen PKB kalau berupa angka. Kalau kosong (baris HIDUP), hitung 66% dari pokok.
        opsen_pkb_potensi: (typeof row[C.opsen]==='number') ? row[C.opsen] : (jumlah_pkb ? Math.round(jumlah_pkb * 0.66) : null),
        swdkllj_potensi: (typeof row[C.swd]==='number') ? row[C.swd] : null,
        catatan_pkb: catatan_pkb,
        bea_pkb_pok: (typeof row[C.beaPok]==='number' && row[C.beaPok]>0) ? row[C.beaPok] : null,
        tgl_akhir_pkb: tglAkhirPkb,
        tgl_awal_stnk: excelDateToIso(row[C.awalStnk]),
        tgl_akhir_stnk: excelDateToIso(row[C.akhirStnk]),
        biaya_stnk: (typeof row[C.stnk]==='number' && row[C.stnk]>0) ? row[C.stnk] : null,
        biaya_plat: (typeof row[C.plat]==='number' && row[C.plat]>0) ? row[C.plat] : null,
        // Data Jasa Raharja: cc dibaca dari teks tipe (mis. "... 1500 cc"); bila tidak ada, nilai lama dipertahankan.
        jumlah_cc: (()=>{ const m = String(row[10]||'').match(/(\d{2,4})\s*cc/i); return m ? Number(m[1]) : (existingJrMap[cleaned]?.cc ?? null); })(),
        kd_plat: existingJrMap[cleaned]?.plat ?? null,
        jr_golongan_manual: existingJrMap[cleaned]?.man ?? null
      });
    }
    const payload = [...payloadMap.values()];
    const duplikat = validRows.length - payload.length;
    let ok=0, fail=0;
    const CHUNK = 500;
    for(let i=0;i<payload.length;i+=CHUNK){
      const chunk = payload.slice(i, i+CHUNK);
      const { error } = await sb.from('kendaraan').upsert(chunk, { onConflict: 'nopol_cleaned' });
      if(error){ fail += chunk.length; logBox.textContent += `Kelompok ${i/CHUNK+1}: ${error.message}\n`; }
      else { ok += chunk.length; logBox.textContent += `Kelompok ${i/CHUNK+1} selesai (${ok}/${payload.length}).\n`; }
    }

    let deleted = 0;
    if(tidakKetemuNopols.length){
      const CHUNK_DEL = 300;
      for(let i=0;i<tidakKetemuNopols.length;i+=CHUNK_DEL){
        const batch = tidakKetemuNopols.slice(i, i+CHUNK_DEL);
        const { data: delData, error: delErr } = await sb.from('kendaraan').delete().in('nopol_cleaned', batch).select('id');
        if(delErr) logBox.textContent += `Gagal menghapus sebagian data tidak ketemu: ${delErr.message}\n`;
        else deleted += (delData||[]).length;
      }
    }

    // FULL-SYNC: semua nopol di database yang tidak lolos saringan (tidak ada di file,
    // "Tidak Ketemu", atau No Rangka beda) dihapus permanen, supaya database persis sama
    // dengan data master yang lolos.
    logBox.textContent += `Memeriksa data lama yang tidak ada di file ini (full-sync)…\n`;
    const allFileCleaned = new Set(validRows.map(r=> rapikanNopol(r[0])));
    const semuaKendaraan = await fetchAllRows(()=> sb.from('kendaraan').select('id, nopol_cleaned'));
    const yatimIds = semuaKendaraan.filter(k=> !allFileCleaned.has(k.nopol_cleaned)).map(k=>k.id);
    let deletedFullSync = 0;
    if(yatimIds.length){
      const CHUNK_DEL2 = 300;
      for(let i=0;i<yatimIds.length;i+=CHUNK_DEL2){
        const batch = yatimIds.slice(i, i+CHUNK_DEL2);
        const { error: delErr2 } = await sb.from('kendaraan').delete().in('id', batch);
        if(delErr2) logBox.textContent += `Gagal menghapus sebagian data full-sync: ${delErr2.message}\n`;
        else deletedFullSync += batch.length;
      }
    }

    try{
      const { data: cj, error: ec } = await sb.rpc('cocokkan_njkb');
      if(!ec && cj) logBox.textContent += `Pencocokan NJKB: kode merk ${cj.cocok_kode}, nama ${cj.cocok_nama}, belum cocok ${cj.tidak_cocok} dari ${cj.total_aktif}.\n`;
    }catch(e){ /* tabel NJKB belum diimpor: dilewati */ }
    logBox.textContent += `Selesai.\nBerhasil diunggah: ${ok}, gagal: ${fail}, digabung karena nopol sama: ${duplikat}.\nDihapus (sebelumnya terdaftar, kini tidak ketemu): ${deleted}.\nDihapus (full-sync, tidak ada di file ini sama sekali): ${deletedFullSync}.\nRincian status: masih hidup ${hidupCount} (tanggal akhir PKB digeser ke siklus berikutnya untuk ${hidupDiperbaruiCount}, nominal PKB lama dipertahankan untuk ${hidupNominalDipertahankanCount}), potensi akan jatuh tempo ${akanJatuhTempoCount}, potensi tunggakan ${tunggakanCount}, data tidak lengkap ${dataLainCount}.`;
    toast('Import master lengkap selesai.', 'success');
  }catch(err){ logBox.textContent += 'Error: '+err.message; toast('Import gagal.', 'error'); }
});

document.getElementById('btn-import-transaksi').addEventListener('click', async ()=>{
  const file = document.getElementById('file-transaksi').files[0];
  const periode = document.getElementById('import-periode').value.trim();
  const logBox = document.getElementById('log-transaksi');
  logBox.classList.remove('hidden'); logBox.textContent = 'Membaca file…\n';
  if(!file || !periode){ logBox.textContent += 'Pilih file dan isi periode terlebih dahulu.'; return; }
  try{
    const rows = await readExcel(file);
    // Beberapa dump Samsat memakai nama kolom tanpa "l" (tg_bayar, tg_akhir_pkb): disamakan.
    rows.forEach(r=>{
      if(r.tgl_bayar==null && r.tg_bayar!=null) r.tgl_bayar = r.tg_bayar;
      if(r.tgl_akhir_pkb==null && r.tg_akhir_pkb!=null) r.tgl_akhir_pkb = r.tg_akhir_pkb;
    });
    logBox.textContent += `${rows.length} baris ditemukan. Mencocokkan nomor polisi…\n`;
    // Angka di dump Samsat berformat Indonesia, mis. "248500,0" (koma = desimal, titik = ribuan).
    const parseNum = (v)=>{
      if(v===null || v===undefined || v==='') return null;
      if(typeof v === 'number') return v;
      let s = v.toString().trim();
      if(!s) return null;
      if(s.includes(',')) s = s.replace(/\./g,'').replace(',','.');
      const n = Number(s);
      return isNaN(n) ? null : n;
    };
    const norm = (s)=> s.toString().trim().toUpperCase().replace(/\s+/g,' ');
    const computePkbPokok = (row)=>{
      // Pokok PKB: utamakan kolom "total_pkb". Kalau kosong, jumlahkan
      // bea_pkb_pok + bea_pkb_tgk1..4 (tagihan pokok yang dipecah per tahun tunggakan).
      // Cadangan: kalau judul kolom tidak persis, cari kolom yang memuat kata "pokok" (bukan opsen/denda/tgk).
      const kPokok = Object.keys(row).find(k=>/pokok/i.test(k) && !/opsen|den|tgk|swd/i.test(k));
      let pkbPokok = parseNum(row['total_pkb']) ?? parseNum(row['pkb_pokok']) ?? (kPokok ? parseNum(row[kPokok]) : null);
      if(pkbPokok === null){
        const parts = ['bea_pkb_pok','bea_pkb_tgk1','bea_pkb_tgk2','bea_pkb_tgk3','bea_pkb_tgk4']
          .map(k=>parseNum(row[k])).filter(v=>v!==null);
        if(parts.length) pkbPokok = parts.reduce((a,b)=>a+b, 0);
      }
      return pkbPokok;
    };

    const rowByNopol = {};
    rows.forEach(r=>{ if(r['no_polisi'] && r['no_polisi'].toString().trim()) rowByNopol[norm(r['no_polisi'])] = r; });
    const nopolList = Object.keys(rowByNopol);
    if(!nopolList.length){ logBox.textContent += 'Kolom nomor polisi tidak ditemukan di file (judul kolom harus "NO POLISI" / "no_polisi"). Tidak ada yang diproses.'; return; }
    const kendaraanMap = {};
    const CHUNK_LOOKUP = 300;
    for(let i=0;i<nopolList.length;i+=CHUNK_LOOKUP){
      const batch = nopolList.slice(i, i+CHUNK_LOOKUP);
      const { data } = await sb.from('kendaraan').select('id, nopol_cleaned').in('nopol_cleaned', batch);
      (data||[]).forEach(k=> kendaraanMap[k.nopol_cleaned] = k.id);
      // Alias: nopol lama kendaraan yang sudah berganti nopol (dari sinkron master) dipakai untuk mencocokkan, supaya tidak dianggap kendaraan baru
      const sisa = batch.filter(n=> !kendaraanMap[n]);
      if(sisa.length){
        const { data: alias } = await sb.from('kendaraan').select('id, nopol_lama').in('nopol_lama', sisa);
        (alias||[]).forEach(k=>{ if(k.nopol_lama) kendaraanMap[k.nopol_lama] = k.id; });
      }
    }

    // Nopol yang belum ada di master, platnya KT, DAN kode plat = 3 (plat merah/dinas):
    // ini kandidat kendaraan dinas baru. Nopol KT tapi kode plat bukan 3 (mis. plat
    // hitam pribadi) dilewati begitu saja, tidak ditawarkan sama sekali.
    const belumAda = nopolList.filter(n=> !kendaraanMap[n]);
    const isKt = n => n.toString().trim().toUpperCase().startsWith('KT');
    const isPlatMerah = n => String(rowByNopol[n]?.['kd_plat'] ?? '').trim() === '3';
    let kandidat = belumAda.filter(n=> isKt(n) && isPlatMerah(n));

    let skipped = 0;
    skipped += belumAda.filter(n=> !(isKt(n) && isPlatMerah(n))).length;

    // Nopol yang sudah pernah di-hold dan DITOLAK sebelumnya tidak ditawarkan lagi
    // terus-menerus tiap bulan — otomatis dilewati.
    if(kandidat.length){
      const kandidatCleaned = kandidat.map(n=> n.toString().trim().toUpperCase().replace(/\s+/g,' '));
      const { data: holdExisting } = await sb.from('kendaraan_hold').select('nopol_cleaned, status').in('nopol_cleaned', kandidatCleaned);
      const ditolakSet = new Set((holdExisting||[]).filter(h=>h.status==='ditolak').map(h=>h.nopol_cleaned));
      if(ditolakSet.size){
        kandidat = kandidat.filter(n=> !ditolakSet.has(n.toString().trim().toUpperCase().replace(/\s+/g,' ')));
        skipped += ditolakSet.size;
      }
    }

    let heldCount = 0;
    if(kandidat.length){
      logBox.textContent += `${kandidat.length} nomor polisi baru plat merah (KT, kode plat 3) ditemukan, menunggu keputusan…\n`;
      const keputusan = await askDecisionForNewNopols(kandidat);
      if(!keputusan){
        skipped += kandidat.length;
        logBox.textContent += `Ditutup tanpa diproses: ${kandidat.length} nopol baru tidak ditambahkan.\n`;
      } else {
        const toCreate = [], toHold = [];
        kandidat.forEach(n=>{
          const v = keputusan[n];
          if(!v || v==='__skip__') skipped++;
          else if(v==='__hold__') toHold.push(n);
          else toCreate.push({ nopol:n, opd_id:v });
        });

        if(toCreate.length){
          const newRows = toCreate.map(c=>({ nopol:c.nopol, nopol_cleaned: c.nopol.toString().trim().toUpperCase().replace(/\s+/g,' '), opd_id: c.opd_id }));
          const { data: inserted, error: insErr } = await sb.from('kendaraan').upsert(newRows, { onConflict: 'nopol_cleaned' }).select('id, nopol_cleaned');
          if(insErr){
            logBox.textContent += `Gagal menambah kendaraan baru: ${insErr.message}\n`;
          } else if(inserted && inserted.length){
            toCreate.forEach(c=>{
              const cleaned = c.nopol.toString().trim().toUpperCase().replace(/\s+/g,' ');
              const found = inserted.find(k=>k.nopol_cleaned===cleaned);
              if(found) kendaraanMap[c.nopol] = found.id;
            });
            logBox.textContent += `${inserted.length} nomor polisi baru ditambahkan ke master (OPD dipilih langsung).\n`;
          }
        }

        heldCount = toHold.length;
        if(toHold.length){
          const holdRows = toHold.map(n=>{
            const row = rowByNopol[n] || {};
            return {
              nopol: n, nopol_cleaned: n.toString().trim().toUpperCase().replace(/\s+/g,' '),
              kd_plat: row['kd_plat']!=null ? String(row['kd_plat']) : null,
              periode, tgl_bayar: excelDateToIso(row['tgl_bayar']),
              pkb_pokok: computePkbPokok(row), pkb_opsen_pok: parseNum(row['pkb_opsen_pok']),
              bea_swdkllj_pok: parseNum(row['bea_swdkllj_pok']), tgl_akhir_pkb: excelDateToIso(row['tgl_akhir_pkb']),
              status: 'pending'
            };
          });
          const { error: holdErr } = await sb.from('kendaraan_hold').upsert(holdRows, { onConflict: 'nopol_cleaned' });
          if(holdErr) logBox.textContent += `Gagal menyimpan data hold: ${holdErr.message}\n`;
          else logBox.textContent += `${toHold.length} nopol di-hold untuk diputuskan nanti (export dari menu Export Data > "Nopol di-hold").\n`;
        }
      }
    }

    // Satu kendaraan hanya satu baris transaksi per periode. Kalau nopol yang sama
    // muncul dua kali dalam file ini, yang terakhir yang dipakai (bukan ditambah dobel).
    const transaksiMap = new Map(); let luarPeriode = 0;
    const kendaraanUpdatePayload = [];
    const updateByKid = new Map();
    for(const row of rows){
      const nopol = row['no_polisi'] ? norm(row['no_polisi']) : null;
      const kId = nopol ? kendaraanMap[nopol] : null;
      if(!kId) continue; // sudah dihitung di 'skipped' di atas (termasuk yang di-hold)
      const pkbPokok = computePkbPokok(row);
      // Hanya pembayaran yang tanggal bayarnya jatuh pada periode yang dipilih yang dicatat sebagai transaksi periode itu.
      // File berisi seluruh kendaraan (snapshot) tetap dipakai memperbarui tanggal master, tetapi tidak dianggap bayar.
      const bayarIsoRow = excelDateToIso(row['tgl_bayar']);
      const dalamPeriode = !!bayarIsoRow && bayarIsoRow.slice(0,7) === periode;
      if(!dalamPeriode){
        luarPeriode++;
        if(row['tgl_bayar'] || row['tgl_akhir_pkb']){
          updateByKid.set(kId, { nopol, bayar: bayarIsoRow, akhirFile: excelDateToIso(row['tgl_akhir_pkb']), awalStnk: excelDateToIso(row['tg_awal_stnk']), akhirStnk: excelDateToIso(row['tg_akhir_stnk']), rangka: (()=>{ const v = row['no_rangka'] ?? row['no_chasis'] ?? row['no_rgk'] ?? row['nomor_rangka'] ?? row['no_rangka_kb']; return v!=null && String(v).trim()!=='' ? String(v).trim().toUpperCase() : null; })(), kdPlat: row['kd_plat']!=null && row['kd_plat']!=='' ? String(row['kd_plat']).trim() : null, cc: parseNum(row['jumlah_cc']), swd: parseNum(row['bea_swdkllj_pok']) });
        }
        continue;
      }
      transaksiMap.set(kId, {
        kendaraan_id: kId, tgl_bayar: excelDateToIso(row['tgl_bayar']),
        pkb_pokok: pkbPokok, pkb_opsen_pok: parseNum(row['pkb_opsen_pok']),
        bea_swdkllj_pok: parseNum(row['bea_swdkllj_pok']), periode, sumber: 'bulanan'
      });
      if(row['tgl_bayar'] || row['tgl_akhir_pkb']){
        updateByKid.set(kId, { nopol, bayar: excelDateToIso(row['tgl_bayar']), akhirFile: excelDateToIso(row['tgl_akhir_pkb']), awalStnk: excelDateToIso(row['tg_awal_stnk']), akhirStnk: excelDateToIso(row['tg_akhir_stnk']), rangka: (()=>{ const v = row['no_rangka'] ?? row['no_chasis'] ?? row['no_rgk'] ?? row['nomor_rangka'] ?? row['no_rangka_kb']; return v!=null && String(v).trim()!=='' ? String(v).trim().toUpperCase() : null; })(), kdPlat: row['kd_plat']!=null && row['kd_plat']!=='' ? String(row['kd_plat']).trim() : null, cc: parseNum(row['jumlah_cc']), swd: parseNum(row['bea_swdkllj_pok']) });
      }
    }
    // Masa akhir PKB di master dimajukan: setelah ada pembayaran, jatuh tempo baru harus
    // SETELAH tanggal bayar (digeser +1 tahun sampai lewat tgl bayar), dan tidak pernah mundur.
    let jrOtomatis5a = 0;
    if(updateByKid.size){
      const ids = [...updateByKid.keys()];
      const existingAkhir = {}; const existingJr = {};
      for(let i=0;i<ids.length;i+=300){
        const { data } = await sb.from('kendaraan').select('id, tgl_akhir_pkb, kd_plat, jumlah_cc, jr_golongan_manual, no_rangka').in('id', ids.slice(i,i+300));
        (data||[]).forEach(k=>{ existingAkhir[k.id] = k.tgl_akhir_pkb; existingJr[k.id] = k; });
      }
      const addYear = (iso)=>{ const d = new Date(iso+'T00:00:00Z'); return new Date(Date.UTC(d.getUTCFullYear()+1, d.getUTCMonth(), d.getUTCDate())).toISOString().slice(0,10); };
      updateByKid.forEach((u, kId)=>{
        const lama = existingAkhir[kId] || null;
        let baru = u.akhirFile || lama;
        if(u.bayar && baru){ let guard=0; while(baru <= u.bayar && guard++ < 10) baru = addYear(baru); }
        if(lama && baru && baru < lama) baru = lama;
        // nopol wajib ikut: tanpa kolom NOT NULL ini, upsert ditolak database dan tanggal master tidak pernah bergeser.
        const upd = { id: kId, nopol: u.nopol, nopol_cleaned: u.nopol };
        if(u.awalStnk) upd.tgl_awal_stnk = u.awalStnk;
        if(u.akhirStnk) upd.tgl_akhir_stnk = u.akhirStnk;
        if(u.bayar) upd.tgl_bayar_terakhir = u.bayar;
        if(baru) upd.tgl_akhir_pkb = baru;
        // Jasa Raharja: kode plat & cc dari dump; SWDKLLJ tepat 3.000 = hanya kartu dana => golongan bebas (5a), kecuali sudah diisi manual.
        const ej = existingJr[kId] || {};
        upd.no_rangka = u.rangka || ej.no_rangka || null;
        upd.kd_plat = u.kdPlat || ej.kd_plat || null;
        upd.jumlah_cc = (u.cc>0) ? u.cc : (ej.jumlah_cc ?? null);
        let man = ej.jr_golongan_manual || null;
        if(!man && u.swd === 3000){ man = '5a'; jrOtomatis5a++; }
        upd.jr_golongan_manual = man;
        kendaraanUpdatePayload.push(upd);
      });
    }
    if(jrOtomatis5a) logBox.textContent += `Jasa Raharja: ${jrOtomatis5a} kendaraan dengan SWDKLLJ tepat Rp3.000 otomatis ditandai golongan 5a (bebas, hanya kartu dana).\n`;
    const transaksiPayload = [...transaksiMap.values()];
    const duplikatDalamFile = Math.max(0, rows.length - skipped - heldCount - luarPeriode - transaksiPayload.length);
    logBox.textContent += `Periode ${periode}: ${transaksiPayload.length} baris dengan tanggal bayar di periode ini dicatat sebagai pembayaran; ${luarPeriode} baris bertanggal bayar di luar periode TIDAK dicatat sebagai pembayaran (hanya memperbarui tanggal master).\n`;

    logBox.textContent += `Mengunggah ${transaksiPayload.length} transaksi dalam beberapa kelompok (periode ${periode}, ditimpa kalau sudah ada)…\n`;
    { const nullPokok = transaksiPayload.filter(t=>t.pkb_pokok===null).length; const c = transaksiPayload[0]; logBox.textContent += `[v2026-10-19b] Cek hasil baca file: ${nullPokok} baris pokok kosong dari ${transaksiPayload.length}. Contoh baris 1: pokok=${c?c.pkb_pokok:'-'}, opsen=${c?c.pkb_opsen_pok:'-'}.\n`; if(nullPokok){ logBox.textContent += `PERINGATAN: ${nullPokok} baris pokok kosong. Kolom terbaca di file: ${Object.keys(rows[0]||{}).filter(k=>k===k.toLowerCase()).join(', ')}\n`; } }
    let ok=0, fail=0;
    const CHUNK = 500;
    // Realisasi bulanan menang atas data master: hapus transaksi bersumber master milik kendaraan yang sama
    // bila periodenya sama atau tanggal bayarnya berdekatan (±45 hari), lalu diganti baris dari file bulanan.
    let masterDiganti = 0;
    try{
      const tglPerId = new Map(transaksiPayload.map(t=>[t.kendaraan_id, t]));
      const idsT = [...tglPerId.keys()];
      for(let i=0;i<idsT.length;i+=300){
        const { data: exM, error: eM } = await sb.from('transaksi_pembayaran').select('id, kendaraan_id, tgl_bayar, periode').eq('sumber','master').in('kendaraan_id', idsT.slice(i,i+300));
        if(eM) break;
        const hapusIds = (exM||[]).filter(t=>{ const b = tglPerId.get(t.kendaraan_id); if(!b) return false; if(t.periode === b.periode) return true; if(!t.tgl_bayar || !b.tgl_bayar) return false; return Math.abs(new Date(String(t.tgl_bayar).slice(0,10)+'T00:00:00Z') - new Date(b.tgl_bayar+'T00:00:00Z')) <= 45*86400000; }).map(t=>t.id);
        if(hapusIds.length){ const { error: eD } = await sb.from('transaksi_pembayaran').delete().in('id', hapusIds); if(!eD) masterDiganti += hapusIds.length; }
      }
    }catch(e){ console.warn('penyesuaian data master gagal', e); }
    if(masterDiganti) logBox.textContent += `${masterDiganti} pembayaran hasil sinkron master diganti mengikuti realisasi bulanan (tanggal/nominal).\n`;
    for(let i=0;i<transaksiPayload.length;i+=CHUNK){
      const chunk = transaksiPayload.slice(i, i+CHUNK);
      let { error } = await sb.from('transaksi_pembayaran').upsert(chunk, { onConflict: 'kendaraan_id,periode' });
      if(error && /sumber/i.test(error.message||'')){ ({ error } = await sb.from('transaksi_pembayaran').upsert(chunk.map(({sumber, ...r})=>r), { onConflict: 'kendaraan_id,periode' })); }
      if(error){ fail += chunk.length; logBox.textContent += `Kelompok transaksi ${i/CHUNK+1}: ${error.message}\n`; }
      else ok += chunk.length;
    }
    for(let i=0;i<kendaraanUpdatePayload.length;i+=CHUNK){
      const chunk = kendaraanUpdatePayload.slice(i, i+CHUNK);
      const { error: errUpd } = await sb.from('kendaraan').upsert(chunk, { onConflict: 'id' });
      if(errUpd) logBox.textContent += `Gagal menggeser masa pajak di master: ${errUpd.message}\n`;
      else logBox.textContent += `Masa pajak master digeser untuk ${chunk.length} kendaraan.\n`;
    }
    { const { count: masihNull } = await sb.from('transaksi_pembayaran').select('*',{count:'exact',head:true}).eq('periode',periode).is('pkb_pokok',null); logBox.textContent += `Verifikasi database: periode ${periode} masih punya ${masihNull ?? '?'} baris pokok kosong.\n`; }
    logBox.textContent += `Selesai. Transaksi berhasil: ${ok}, gagal: ${fail}, nopol tidak ditemukan/non-KT: ${skipped}, di-hold menunggu keputusan: ${heldCount}, digabung karena nopol sama di file: ${duplikatDalamFile}.`;
    toast('Import transaksi selesai.', 'success');
  }catch(err){ logBox.textContent += 'Error: '+err.message; toast('Import gagal.', 'error'); }
});
