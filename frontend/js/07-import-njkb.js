/* ---------------- IMPORT NJKB ---------------- */
// Format baru (NJKB_PERGUB_2025_PDE-permend_2026.xlsx): satu lembar bernama "NJKB" dengan kolom
// kd_merk 2025, kd_merek 2024 / asli, nm_merek_kb, nm_model_kb, thn, NJKB / NJUB, bobot, ...
function parseNjkbBaru(aoa){
  let hi = aoa.findIndex(r=> r && r.some(c=> typeof c==='string' && c.trim().toLowerCase()==='kd_merk 2025'));
  if(hi<0) return null;
  const H = {}; aoa[hi].forEach((c,i)=>{ if(c!=null) H[String(c).trim().toLowerCase()] = i; });
  const iKode=H['kd_merk 2025'], iAsli=H['kd_merek 2024 / asli'], iMerk=H['nm_merek_kb'], iTipe=H['nm_model_kb'],
        iThn=H['thn'], iNj=H['njkb / njub'], iBo=H['bobot'], iJenis=H['jenis dasar 2 / uben'], iTgl=H['tanggal'];
  const num = (v)=>{ if(v==null||v==='') return NaN; if(typeof v==='number') return v; let t=String(v).trim(); if(t.includes(',')) t=t.replace(/\./g,'').replace(',','.'); return Number(t); };
  const tglVal = (v)=> v instanceof Date ? v.getTime() : (typeof v==='number' ? v : 0);
  const utama = new Map(), alias = new Map();
  let baris = 0;
  for(let i=hi+1;i<aoa.length;i++){
    const r = aoa[i]; if(!r) continue;
    const kode = r[iKode] ? String(r[iKode]).trim().toUpperCase() : '';
    const th = parseInt(r[iThn],10), nj = num(r[iNj]), bo = num(r[iBo]);
    if(!kode || !th || !(nj>0) || !(bo>0)) continue;
    baris++;
    const base = { tahun: th, merk: String(r[iMerk]||'').trim(), tipe: String(r[iTipe]||'').trim(), njkb: Math.round(nj), bobot: bo,
                   dp_pkb: Math.round(nj*bo), jenis: String(r[iJenis]||'').trim() || null };
    const t = tglVal(r[iTgl]);
    const put = (m, k)=>{ const key=k+'|'+th; const old=m.get(key); if(!old || t>=old._t) m.set(key, Object.assign({kode_merk:k,_t:t}, base)); };
    put(utama, kode);
    const asli = r[iAsli] ? String(r[iAsli]).trim().toUpperCase() : '';
    if(asli && asli!==kode && !/ISI JIKA ADA/.test(asli)) put(alias, asli);
  }
  // kode lama (2024/asli) hanya ditambahkan kalau belum dipakai kode utama
  for(const [k,v] of alias) if(!utama.has(k)) utama.set(k,v);
  return { rows:[...utama.values()].map(({_t,...x})=>x), baris };
}

document.getElementById('btn-import-njkb').addEventListener('click', async ()=>{
  const file = document.getElementById('file-njkb').files[0];
  const logBox = document.getElementById('log-njkb');
  logBox.classList.remove('hidden'); logBox.textContent = 'Membaca file NJKB…\n';
  if(!file){ logBox.textContent += 'Pilih file terlebih dahulu.'; return; }
  try{
    const bin = await new Promise((res,rej)=>{ const r=new FileReader(); r.onload=e=>res(e.target.result); r.onerror=rej; r.readAsBinaryString(file); });
    // Format baru: ada lembar "NJKB". Hanya lembar itu yang dibaca (file bisa memuat lembar lain yang sangat besar).
    const namaSheets = XLSX.read(bin,{type:'binary',bookSheets:true}).SheetNames;
    const lembarBaru = namaSheets.find(n=> /^njkb$/i.test(n.trim()));
    if(lembarBaru){
      logBox.textContent += `Format baru terdeteksi (lembar "${lembarBaru}"). Membaca…\n`;
      const wbB = XLSX.read(bin,{type:'binary',cellDates:true,sheets:[lembarBaru]});
      const hasil = parseNjkbBaru(XLSX.utils.sheet_to_json(wbB.Sheets[lembarBaru],{header:1,defval:null,raw:true}));
      if(hasil && hasil.rows.length){
        const rowsB = hasil.rows;
        logBox.textContent += `${hasil.baris} baris terbaca, ${rowsB.length} kombinasi kode merk + tahun unik. Menyimpan…\n`;
        let okB=0, failB=0;
        for(let i=0;i<rowsB.length;i+=1000){
          const { error } = await sb.from('njkb_ref').upsert(rowsB.slice(i,i+1000), { onConflict: 'kode_merk,tahun' });
          if(error){ failB += Math.min(1000, rowsB.length-i); logBox.textContent += `Kelompok ${i/1000+1}: ${error.message}\n`; }
          else okB += Math.min(1000, rowsB.length-i);
        }
        logBox.textContent += `Tersimpan: ${okB}, gagal: ${failB}. Mencocokkan kendaraan…\n`;
        const { data: cjB, error: ecB } = await sb.rpc('cocokkan_njkb');
        if(ecB) logBox.textContent += `Pencocokan gagal: ${ecB.message}`;
        else logBox.textContent += `Selesai. Cocok lewat kode merk: ${cjB.cocok_kode}, lewat nama merek/tipe: ${cjB.cocok_nama}, belum cocok: ${cjB.tidak_cocok} dari ${cjB.total_aktif} kendaraan aktif.`;
        toast('Import NJKB selesai.', 'success');
        return;
      }
    }
    const wb = XLSX.read(bin,{type:'binary'});
    const map = new Map();
    for(const nama of wb.SheetNames){
      if(/^(njub|sheet)/i.test(nama.trim())) continue; // lembar NJUB (ubah bentuk) & lembar bantu dilewati
      const aoa = XLSX.utils.sheet_to_json(wb.Sheets[nama], {header:1, defval:null, raw:true});
      let hdr = null, n = 0;
      const jenis = nama.replace(/^\s*\d+\s*[.,]\s*/,'').trim();
      for(const row of aoa){
        if(!hdr){
          if(row && row.some(c=> typeof c==='string' && c.trim().toUpperCase()==='KODE MERK')){
            hdr = {}; row.forEach((c,i)=>{ if(c!=null) hdr[String(c).trim().toUpperCase()] = i; });
          }
          continue;
        }
        const g = (k)=> (k in hdr) ? row[hdr[k]] : null;
        const km = g('KODE MERK'), th = parseInt(g('TAHUN BUAT'),10), nj = Number(g('NJKB')), bo = Number(g('BOBOT'));
        if(!km || !th || !nj || !bo) continue;
        const dpRaw = Number(g('DP PKB'));
        const kode = String(km).trim().toUpperCase();
        map.set(kode+'|'+th, { kode_merk: kode, tahun: th, merk: String(g('MERK')||'').trim(), tipe: String(g('TYPE')||'').trim(),
          njkb: nj, bobot: bo, dp_pkb: Math.round(dpRaw>0 ? dpRaw : nj*bo), jenis });
        n++;
      }
      logBox.textContent += `Lembar "${nama}": ${n} baris.\n`;
    }
    const rows = [...map.values()];
    if(!rows.length){ logBox.textContent += 'Tidak ada baris NJKB yang terbaca. Pastikan ada kolom KODE MERK, TAHUN BUAT, NJKB, BOBOT.'; return; }
    logBox.textContent += `Total ${rows.length} baris NJKB unik. Menyimpan…\n`;
    let ok = 0, fail = 0;
    for(let i=0;i<rows.length;i+=1000){
      const { error } = await sb.from('njkb_ref').upsert(rows.slice(i,i+1000), { onConflict: 'kode_merk,tahun' });
      if(error){ fail += Math.min(1000, rows.length-i); logBox.textContent += `Kelompok ${i/1000+1}: ${error.message}\n`; }
      else ok += Math.min(1000, rows.length-i);
    }
    logBox.textContent += `Tersimpan: ${ok}, gagal: ${fail}. Mencocokkan kendaraan…\n`;
    const { data: cj, error: ec } = await sb.rpc('cocokkan_njkb');
    if(ec) logBox.textContent += `Pencocokan gagal: ${ec.message}`;
    else logBox.textContent += `Selesai. Cocok lewat kode merk: ${cj.cocok_kode}, lewat nama merek/tipe: ${cj.cocok_nama}, belum cocok: ${cj.tidak_cocok} dari ${cj.total_aktif} kendaraan aktif.`;
    toast('Import NJKB selesai.', 'success');
  }catch(err){ logBox.textContent += 'Error: '+err.message; toast('Import NJKB gagal.', 'error'); }
});
