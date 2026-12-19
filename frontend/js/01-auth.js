const sb = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

let currentUser = null;
let opdList = [];
let kendaraanOffset = 0;
const KENDARAAN_PAGE_SIZE = 40;
// Nilai teks yang aman dipakai di dalam atribut onclick (nama OPD boleh berisi tanda kutip / &).
const qa = (v)=> JSON.stringify(String(v==null?'':v)).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;');
let ringkasanData = [];
let ringkasanSort = { col: 'total_tunggakan', dir: 'desc' };
let activeMutasiKendaraanId = null;
let activeStatusTarget = null; // {id, nopol, newStatus}

function toast(msg, type=''){
  const el = document.createElement('div');
  el.className = 'toast ' + type;
  el.textContent = msg;
  document.getElementById('toast-container').appendChild(el);
  setTimeout(()=>el.remove(), 4000);
}
function fmtRupiah(n){
  n = Number(n||0);
  return 'Rp ' + n.toLocaleString('id-ID', {maximumFractionDigits:0});
}
function fmtDate(d){
  if(!d) return '-';
  // tanggal 'YYYY-MM-DD' dibaca sebagai tanggal lokal (bukan UTC) supaya tidak mundur sehari
  const dt = (typeof d==='string' && /^\d{4}-\d{2}-\d{2}$/.test(d)) ? new Date(d+'T00:00:00') : new Date(d);
  return dt.toLocaleDateString('id-ID', {day:'2-digit',month:'short',year:'numeric'});
}
async function logAudit(aksi, entitas, entitas_id, detail){
  try{
    const { error } = await sb.from('audit_log').insert({
      aksi, entitas, entitas_id, oleh: currentUser?.id || null, detail: detail || {}
    });
    if(error) console.warn('audit log gagal', error.message);
  }catch(e){ console.warn('audit log gagal', e); }
}

/* ---------------- AUTH ---------------- */
document.getElementById('login-form').addEventListener('submit', async (e)=>{
  e.preventDefault();
  const email = document.getElementById('login-email').value;
  const password = document.getElementById('login-password').value;
  const errEl = document.getElementById('login-error');
  errEl.textContent = '';
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if(error){ errEl.textContent = 'Email atau kata sandi salah.'; return; }
  currentUser = data.user;
  enterApp();
});
document.getElementById('btn-logout').addEventListener('click', async ()=>{
  await sb.auth.signOut();
  location.reload();
});
async function checkSession(){
  const { data } = await sb.auth.getSession();
  if(data.session){
    currentUser = data.session.user;
    enterApp();
  }
}
function enterApp(){
  document.getElementById('login-screen').classList.add('hidden');
  document.getElementById('app-screen').classList.remove('hidden');
  document.getElementById('today-label').textContent = new Date().toLocaleDateString('id-ID', {weekday:'long', day:'numeric', month:'long', year:'numeric'});
  loadOpdList();
  loadDashboard();
  setTimeout(()=>msOtomatis(), 1500);
  setTimeout(()=>{ sinkronTindakLanjut().catch(()=>{}); }, 4000);
}
document.addEventListener('DOMContentLoaded', checkSession); // mulai setelah semua modul js termuat


/* ---------------- SINKRON MASTER DARI GOOGLE DRIVE (lewat Apps Script) ---------------- */
const DRIVE_FILE_BAWAAN = 'ID_FILE_GOOGLE_DRIVE_ANDA';
async function ambilPengaturanApp(){
  const { data } = await sb.from('pengaturan_app').select('kunci, nilai');
  const o = {}; (data||[]).forEach(r=> o[r.kunci] = r.nilai); return o;
}
async function simpanPengaturanApp(kunci, nilai){
  return sb.from('pengaturan_app').upsert({ kunci, nilai: String(nilai ?? ''), updated_at: new Date().toISOString() }, { onConflict: 'kunci' });
}
async function unduhMasterAppsScript(cfg){
  const url = (cfg.gdrive_script_url||'').trim();
  const fileId = (cfg.gdrive_file_id||'').trim() || DRIVE_FILE_BAWAAN;
  const r = await fetch(`${url}${url.includes('?')?'&':'?'}token=${encodeURIComponent((cfg.gdrive_token||'').trim())}&file=${encodeURIComponent(fileId)}`);
  if(!r.ok) throw new Error('Apps Script tidak merespons (HTTP '+r.status+')');
  let j; try{ j = await r.json(); }catch(e){ throw new Error('Respons Apps Script bukan JSON. Pastikan akses Web App diatur "Anyone".'); }
  if(j.error) throw new Error(j.error);
  const bin = atob(j.base64); const bytes = new Uint8Array(bin.length);
  for(let i=0;i<bin.length;i++) bytes[i] = bin.charCodeAt(i);
  return { buf: bytes.buffer, nama: j.nama, modified: j.modified };
}
function angkaMaster(v){
  if(v===null || v===undefined || v==='') return null;
  const n = typeof v==='number' ? v : Number(String(v).replace(/[^\d,-]/g,'').replace(',','.'));
  return isNaN(n) ? null : n;
}
// Nopol baru dibaca dari kolom Status/Keterangan bila master menandai nopol berganti.
function cariNopolBaru(status, ket, nopolLama){
  const teks = ((status||'')+' '+(ket||'')).toString();
  if(!/nopol|no\.?\s*pol|plat|berganti|berubah|ganti/i.test(teks)) return null;
  const lamaC = String(nopolLama||'').trim().toUpperCase().replace(/\s+/g,' ');
  const re = /\bK[A-Z]{1,3}\s*-?\s*\d{1,4}\s*[A-Z]{0,3}\b/g;
  const kand = (teks.toUpperCase().match(re)||[]).map(x=> x.trim().replace(/\s+/g,' ')).filter(x=> x !== lamaC && /\d/.test(x));
  return kand.length ? kand[kand.length-1] : null;
}
// Nopol bertanda X di master (mis. "KTBBX 1234", "X KT 1234 AB", "KT 1234 AB X") = nopol dihapus.
// Mengembalikan nopol bersih tanpa X bila bertanda, selain itu null.
function bacaTandaHapus(nopol){
  const t = String(nopol||'').trim().toUpperCase().replace(/\s+/g,' ');
  let m;
  if((m = t.match(/^([A-Z]{1,4})X\s*-?\s*(\d.*)$/)) ) return (m[1]+' '+m[2]).trim();       // KTBBX 1234
  if((m = t.match(/^X[\s-]+([A-Z]{1,4}.*\d.*)$/))) return m[1].trim();                       // X KT 1234 AB
  if((m = t.match(/^([A-Z]{1,4}\s*\d{1,4}\s*[A-Z]{1,3})(?:\s+|\s*-\s*)X$/))) return m[1].trim();    // KT 1234 AB X
  return null;
}
/* ---- SINKRON MASTER v2: pratinjau dulu, baru terapkan. Dua sumber: master pantau (pembayaran surat) & master seluruh kendaraan ---- */
const MS_NAMA = { pantau:'Master pantau (pembayaran surat)', baru:'Master seluruh kendaraan (pemutakhiran data)' };
let msRencana = null, msSedangJalan = false;
const msLS = (k, d)=>{ try{ const v = localStorage.getItem(k); return v===null ? d : v; }catch(_){ return d; } };
const msLSset = (k, v)=>{ try{ localStorage.setItem(k, v); }catch(_){} };
const msNormH = (h)=> String(h||'').toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_+|_+$/g,'');
const msKanon = (n)=> String(n||'').trim().toUpperCase().replace(/\s+/g,' ');
const msHariIni = ()=> new Date().toISOString().slice(0,10);
// Tanggal: nomor seri Excel dibaca sendiri sebagai UTC (tidak bergeser zona waktu); teks "10 Oct 2026" / "19 November 2027" juga terbaca.
function msTgl(v){
  if(v==null || v==='') return null;
  if(v instanceof Date) return isNaN(v) ? null : new Date(Date.UTC(v.getFullYear(), v.getMonth(), v.getDate())).toISOString().slice(0,10);
  if(typeof v === 'number'){ if(v < 20000 || v > 80000) return null; return new Date(Date.UTC(1899,11,30) + Math.round(v)*86400000).toISOString().slice(0,10); }
  const t = String(v).trim();
  if(/^\d{4}-\d{2}-\d{2}/.test(t)) return t.slice(0,10);
  let m = t.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})$/);
  if(m) return `${m[3]}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`;
  m = t.match(/^(\d{1,2})\s+([A-Za-z]+)\.?\s+(\d{4})$/);
  if(m){
    const bln = { jan:1, feb:2, mar:3, apr:4, mei:5, may:5, jun:6, jul:7, agu:8, agt:8, aug:8, sep:9, okt:10, oct:10, nov:11, des:12, dec:12 };
    const b = bln[m[2].slice(0,3).toLowerCase()];
    if(b) return `${m[3]}-${String(b).padStart(2,'0')}-${m[1].padStart(2,'0')}`;
  }
  return null;
}
function msStatus(s){
  const t = String(s||'').toUpperCase().replace(/\s+/g,' ').trim();
  if(/SUDAH\s*BAYAR/.test(t)) return 'SUDAH BAYAR';
  if(/JATUH\s*TEMPO\s*BERUBAH/.test(t)) return 'JATUH TEMPO BERUBAH';
  if(/BAYAR\s*SEBAGIAN/.test(t)) return 'BAYAR SEBAGIAN';
  if(/NOPOL\s*BERGANTI/.test(t)) return 'NOPOL BERGANTI';
  if(/TIDAK\s*DITEMUKAN/.test(t)) return 'TIDAK DITEMUKAN';
  if(/PERIKSA\s*MANUAL/.test(t)) return 'PERIKSA MANUAL';
  if(/BELUM\s*BAYAR/.test(t)) return 'BELUM BAYAR';
  return t;
}
const msPolaX = (n)=> /^[A-Z]{2,4}X\d{1,4}$/.test(String(n||'').toUpperCase().replace(/\s+/g,''));
async function msAmbilDrive(sumber){
  const cfg = await ambilPengaturanApp();
  const url = (cfg.gdrive_script_url||'').trim(); const kode = (cfg.gdrive_token||'').trim();
  if(!url) throw new Error('Isi dan simpan URL Web App Apps Script terlebih dahulu');
  const fileId = sumber==='baru' ? (cfg.gdrive_file_id_baru||'').trim() : ((cfg.gdrive_file_id||'').trim() || DRIVE_FILE_BAWAAN);
  const q = `k=${encodeURIComponent(kode)}&token=${encodeURIComponent(kode)}` + (sumber==='baru' ? '&s=baru' : '') + (fileId ? `&file=${encodeURIComponent(fileId)}` : '');
  let r;
  try{ r = await fetch(url + (url.includes('?')?'&':'?') + q, { redirect:'follow' }); }
  catch(e){ throw new Error('Gagal menghubungi Apps Script (Failed to fetch). Cek akses deployment "Siapa saja", izin skrip, dan pemblokir iklan'); }
  if(!r.ok) throw new Error('Apps Script tidak merespons (HTTP '+r.status+')');
  const teks = (await r.text()).trim();
  if(teks === 'ditolak') throw new Error('Kode rahasia salah');
  if(teks.startsWith('<')) throw new Error('Skrip meminta login Google, deploy ulang dengan akses Siapa saja');
  let b64 = teks, nama = null;
  if(teks.startsWith('{')){ let j; try{ j = JSON.parse(teks); }catch(e){ throw new Error('Jawaban Apps Script tidak dapat dibaca'); } if(j.error) throw new Error(String(j.error).replace(/\.+$/,'')); b64 = j.base64 || ''; nama = j.nama || null; }
  b64 = b64.replace(/\s+/g,'');
  if(b64.length < 100 || !/^[A-Za-z0-9+/=]+$/.test(b64)) throw new Error('Jawaban Apps Script bukan file Excel (base64 tidak valid)');
  const bin = atob(b64); const bytes = new Uint8Array(bin.length);
  for(let i=0;i<bin.length;i++) bytes[i] = bin.charCodeAt(i);
  return { buf: bytes.buffer, nama: nama || MS_NAMA[sumber] };
}
// Baca master -> daftar baris. Sheet: "MASTER KENDARAAN ..." (sumber baru) / KENDARAAN / berawalan "master ... kendaraan" / sheet mana pun yang punya NOPOL dan Status.
function msBaca(buf, sumber){
  const wb = XLSX.read(buf, { type:'array', cellDates:false });
  const punya = (nm)=>{ const m = XLSX.utils.sheet_to_json(wb.Sheets[nm], { header:1, defval:null, raw:true, range:0 }); const h = (m[0]||[]).map(msNormH); return h.some(x=>/^nopol|no_polisi/.test(x)) && h.includes('status'); };
  const urut = [];
  if(sumber==='baru') wb.SheetNames.filter(n=>/^master.*kendaraan/i.test(n)).forEach(n=>urut.push(n));
  wb.SheetNames.filter(n=>/^kendaraan$/i.test(n.trim())).forEach(n=>urut.push(n));
  wb.SheetNames.filter(n=>/^master.*kendaraan/i.test(n)).forEach(n=>urut.push(n));
  wb.SheetNames.forEach(n=>urut.push(n));
  const nmSheet = [...new Set(urut)].find(n=> punya(n)) || [...new Set(urut)].find(n=> { const m = XLSX.utils.sheet_to_json(wb.Sheets[n], { header:1, defval:null }); return (m[0]||[]).map(msNormH).some(x=>/^nopol|no_polisi/.test(x)); });
  if(!nmSheet) throw new Error('Sheet master tidak ditemukan (butuh kolom NOPOL dan Status)');
  const aoa = XLSX.utils.sheet_to_json(wb.Sheets[nmSheet], { header:1, defval:null, raw:true });
  const hdr = (aoa[0]||[]).map(msNormH);
  const idx = (re)=> hdr.findIndex(h=> re.test(h));
  const c = {
    nopol: hdr.findIndex(h=> h==='nopol') >= 0 ? hdr.findIndex(h=> h==='nopol') : idx(/nopol|no_polisi/),
    akhir: idx(/^tg_?akhir_pkb_simpator$/) >= 0 ? idx(/^tg_?akhir_pkb_simpator$/) : idx(/akhir.*pkb|tg_akhir/),
    bayar: idx(/bayar.*terakhir|^tg_?bayar|^tgl_?bayar/),
    status: hdr.indexOf('status'), ket: idx(/keterangan/), dicek: idx(/dicek/)
  };
  if(c.nopol < 0) throw new Error('Kolom NOPOL tidak ditemukan di sheet "'+nmSheet+'"');
  // kolom nominal: buang akhiran _rp/_rupiah, cari berurutan; JANGAN pola longgar "mengandung pkb" (kolom tg_akhir_pkb_simpator ikut cocok)
  const hn = hdr.map(h=> h.replace(/_(rp|rupiah)$/,''));
  let kPokok = -1;
  for(const nm of ['pokok_pkb','realisasi_pkb','nominal_pkb','pkb_pokok','bea_pkb_pokok','bea_pkb_pok','jumlah_pkb','realisasi','jumlah_realisasi','nominal','jumlah_bayar']){ const i = hn.indexOf(nm); if(i>=0){ kPokok = i; break; } }
  if(kPokok < 0) kPokok = hn.findIndex(h=> /^(pokok|realisasi|nominal)/.test(h) && !/denda|opsen|swd|jr|tunggak/.test(h));
  const peta = new Map(); let nBaris = 0; const hitung = {};
  for(let i=1;i<aoa.length;i++){
    const r = aoa[i]; if(!r || r[c.nopol]==null || String(r[c.nopol]).trim()==='') continue;
    nBaris++;
    const raw = String(r[c.nopol]).trim();
    const status = msStatus(c.status>=0 ? r[c.status] : '');
    const ket = c.ket>=0 ? String(r[c.ket]||'') : '';
    let nopol = msKanon(raw), lama = null, baru = null, hapusX = false;
    const pecah = raw.split(/\s*(?:→|->|=>|➔|➜)\s*/);
    if(pecah.length >= 2){ lama = msKanon(pecah[0]); baru = msKanon(pecah[pecah.length-1]); nopol = lama; }
    else if(status === 'NOPOL BERGANTI'){ const b = cariNopolBaru(c.status>=0 ? r[c.status] : '', ket, nopol); if(b){ lama = nopol; baru = b; } }
    if(baru && msPolaX(baru)) hapusX = true;
    if(!baru){ const bx = bacaTandaHapus(nopol); if(bx){ hapusX = true; baru = nopol; nopol = bx; lama = bx; } else if(msPolaX(nopol)){ hapusX = true; lama = nopol; baru = nopol; } }
    const akhir = msTgl(r[c.akhir]), bayar = c.bayar>=0 ? msTgl(r[c.bayar]) : null, dicek = c.dicek>=0 ? msTgl(r[c.dicek]) : null;
    const pk = kPokok>=0 ? angkaMaster(r[kPokok]) : null;
    const kunci = msKanon(lama || nopol);
    const rowO = { nopol: kunci, lama: lama||null, baru: baru||null, hapusX, status, ket, akhir, bayar, dicek, pokok: (pk && pk>0) ? pk : null,
      tdkDitemukan: status==='TIDAK DITEMUKAN' || (!status && /tidak\s+(ditemukan|terdaftar|tercatat)|tidak\s+ada\s+(di|pada)\s+simpator/i.test(ket)) };
    const ada = peta.get(kunci);
    if(!ada || (akhir && (!ada.akhir || akhir > ada.akhir))) peta.set(kunci, rowO);   // nopol ganda: pakai TG AKHIR terbaru
    hitung[status||'(kosong)'] = (hitung[status||'(kosong)']||0) + 1;
  }
  return { rows: [...peta.values()], sheet: nmSheet, nBaris, hitung, kolomPokok: kPokok>=0 ? (aoa[0][kPokok]) : null, dicekMax: [...peta.values()].map(r=>r.dicek).filter(Boolean).sort().pop() || null };
}
const msBedaTglBln = (a, b)=> {   // beda tanggal DAN bulan (tahun saja tidak dihitung; 29 Feb = 28 Feb)
  if(!a || !b) return false;
  const norm = (t)=> t.slice(5) === '02-29' ? '02-28' : t.slice(5);
  return norm(a) !== norm(b);
};
async function msSusunRencana(master, sumber){
  const rows = master.rows;
  const kunciSet = new Set();
  rows.forEach(r=>{ kunciSet.add(r.nopol); if(r.baru) kunciSet.add(msKanon(r.baru)); });
  const ada = new Map();   // nopol_cleaned -> kendaraan
  const semua = [...kunciSet];
  for(let i=0;i<semua.length;i+=200){
    const { data, error } = await sb.from('kendaraan').select('id, nopol, nopol_cleaned, tgl_akhir_pkb, opd_id, atas_nama, status_kendaraan').in('nopol_cleaned', semua.slice(i,i+200));
    if(error) throw new Error('Gagal membaca kendaraan: '+error.message);
    (data||[]).forEach(k=> ada.set(msKanon(k.nopol_cleaned), k));
  }
  const rc = { tempo:[], bayar:[], sebagian:[], ganti:[], hapusNopol:[], hilang:[], mutasi:[], sama:0, sudahDihapus:0, dilewati:[] };
  const lamaSet = new Set(rows.filter(r=>r.lama && r.baru && !r.hapusX).map(r=>r.nopol));
  const lewat = (r, alasan)=> rc.dilewati.push({ nopol: r.lama && r.baru ? `${r.lama} → ${r.baru}` : r.nopol, status: r.status, alasan });
  const hariIni = msHariIni();
  const calonBayar = [];
  for(const r of rows){
    if(r.status === 'PERIKSA MANUAL'){ lewat(r, 'Status PERIKSA MANUAL'); continue; }
    let k = ada.get(r.nopol);
    // nopol berganti / dihapus
    if(r.lama && r.baru){
      const kBaru = ada.get(msKanon(r.baru));
      if(r.hapusX){
        if(!k){ lewat(r, 'Nopol dihapus (pola X), tidak ada di aplikasi'); continue; }
        if(k.status_kendaraan === 'dihapus'){ rc.sudahDihapus++; continue; }
        rc.hapusNopol.push({ k, baru:r.baru, dicek:r.dicek }); continue;
      }
      if(k && k.status_kendaraan === 'dihapus'){ rc.sudahDihapus++; continue; }
      if(k && kBaru && k.id !== kBaru.id){ lewat(r, 'Nopol baru '+r.baru+' sudah dipakai kendaraan lain'); continue; }
      if(!k && !kBaru){ lewat(r, 'Nopol lama tidak ada di aplikasi'); continue; }
      if(k && !kBaru) rc.ganti.push({ k, baru:r.baru, dicek:r.dicek });
      k = k || kBaru;   // sudah pernah diganti: lanjut urus jatuh tempo / pembayarannya
    }
    if(!k){ lewat(r, 'Nopol tidak ada di aplikasi'); continue; }
    if(k.status_kendaraan === 'dihapus'){ rc.sudahDihapus++; continue; }
    if(r.tdkDitemukan){
      if(lamaSet.has(r.nopol)) continue;   // pengaman: nopol lama yang sedang diganti tidak diusulkan dihapus
      if(k.status_kendaraan === 'aktif') rc.hilang.push({ k, dicek:r.dicek });
      continue;
    }
    if(k.status_kendaraan !== 'aktif'){ lewat(r, 'Kendaraan berstatus '+k.status_kendaraan); continue; }
    const lamaTempo = k.tgl_akhir_pkb ? String(k.tgl_akhir_pkb).slice(0,10) : null;
    const beda = !!r.akhir && lamaTempo !== r.akhir;
    let tahan = false;
    if(beda && lamaTempo && msBedaTglBln(lamaTempo, r.akhir)){ rc.mutasi.push({ k, lama:lamaTempo, baru:r.akhir, dicek:r.dicek }); tahan = true; }   // jatuh tempo ditahan sampai dikonfirmasi
    else if(beda) rc.tempo.push({ k, lama:lamaTempo, baru:r.akhir });
    if(tahan) continue;
    if((r.status==='SUDAH BAYAR' || r.status==='JATUH TEMPO BERUBAH' || r.status==='NOPOL BERGANTI') && r.bayar && r.bayar <= hariIni && r.akhir && r.akhir >= hariIni) calonBayar.push({ k, r, jenis:'bayar' });
    else if(r.status==='BAYAR SEBAGIAN' && r.bayar && r.bayar <= hariIni) calonBayar.push({ k, r, jenis:'sebagian' });
    else if(!beda && !r.lama) rc.sama++;
  }
  // pembayaran: bandingkan dengan transaksi yang sudah ada (bulanan menang; catatan master diperbarui; tidak dobel)
  const exMap = new Map();
  const ids = [...new Set(calonBayar.map(x=>x.k.id))];
  for(let i=0;i<ids.length;i+=150){
    const { data } = await sb.from('transaksi_pembayaran').select('id, kendaraan_id, tgl_bayar, periode, sumber, pkb_pokok').in('kendaraan_id', ids.slice(i,i+150));
    (data||[]).forEach(t=>{ if(!exMap.has(t.kendaraan_id)) exMap.set(t.kendaraan_id, []); exMap.get(t.kendaraan_id).push(t); });
  }
  const tg = (t)=> String(t.tgl_bayar).slice(0,10);
  for(const { k, r, jenis } of calonBayar){
    const ex = exMap.get(k.id) || [];
    const sel = (t)=> Math.abs(new Date(tg(t)+'T00:00:00Z') - new Date(r.bayar+'T00:00:00Z'));
    if(ex.some(t=> t.sumber !== 'master' && (t.periode === r.bayar.slice(0,7) || sel(t) <= 45*86400000))){ rc.sama++; continue; }   // sudah ada realisasi asli: bulanan menang
    const masterRows = ex.filter(t=> t.sumber === 'master').sort((a,b)=> tg(b).localeCompare(tg(a)));
    const target = masterRows.length && sel(masterRows[0]) <= 120*86400000 ? masterRows[0] : null;
    const pokok = jenis==='sebagian' ? null : r.pokok;
    if(target && tg(target) === r.bayar && (jenis==='sebagian' || !pokok || Number(target.pkb_pokok||0) === pokok)){ rc.sama++; continue; }
    (jenis==='sebagian' ? rc.sebagian : rc.bayar).push({ k, bayar:r.bayar, pokok, akhir:r.akhir, target, dicek:r.dicek });
  }
  return rc;
}
function msCatatan(tipe, x){
  if(tipe==='hilang') return `Dihapus karena tidak ditemukan di SIMPATOR berdasarkan pengecekan tanggal ${fmtDate(x.dicek || msHariIni())}`;
  if(tipe==='hapusNopol') return `Nopol dihapus di SIMPATOR (menjadi ${x.baru}), pengecekan tanggal ${fmtDate(x.dicek || msHariIni())}`;
  if(tipe==='mutasi') return `Mutasi keluar: jatuh tempo di SIMPATOR berubah dari ${fmtDate(x.lama)} menjadi ${fmtDate(x.baru)} berdasarkan pengecekan tanggal ${fmtDate(x.dicek || msHariIni())}`;
  return '';
}
async function msTerapkan(rc, opsi, otomatis){
  const hasil = { tempo:0, bayar:0, sebagian:0, ganti:0, hapusNopol:0, hilang:0, mutasi:0, gagal:0, galat:[] };
  const riwayat = [];
  const kerja = async (daftar, fn, bagi=6)=>{ let i = 0; await Promise.all(Array.from({length:bagi}, async ()=>{ while(i < daftar.length){ const x = daftar[i++]; try{ await fn(x); }catch(e){ hasil.gagal++; hasil.galat.push(String(e.message||e)); } } })); };
  const oleh = currentUser?.id || null;
  if(opsi.ganti) await kerja(rc.ganti, async (x)=>{
    const { error } = await sb.from('kendaraan').update({ nopol: x.baru, nopol_cleaned: x.baru, nopol_lama: x.k.nopol }).eq('id', x.k.id);
    if(error) throw new Error(`${x.k.nopol}: ${error.message}`);
    hasil.ganti++;
    riwayat.push({ kendaraan_id:x.k.id, opd_id:x.k.opd_id||null, nopol:x.baru, jenis:'nopol_berubah', keterangan:`Ganti nopol dari ${x.k.nopol} (sesuai master SIMPATOR, pengecekan ${fmtDate(x.dicek||msHariIni())})`, detail:{ lama:x.k.nopol, baru:x.baru, atas_nama:x.k.atas_nama||null }, sumber:'master' });
  });
  const mutasiId = new Set(opsi.mutasi ? rc.mutasi.map(x=>x.k.id) : []);
  if(opsi.tempo) await kerja(rc.tempo, async (x)=>{
    const { error } = await sb.from('kendaraan').update({ tgl_akhir_pkb: x.baru }).eq('id', x.k.id);
    if(error) throw new Error(`${x.k.nopol}: ${error.message}`); hasil.tempo++;
  });
  const simpanBayar = async (x, sebagian)=>{
    const { data: sv } = sebagian ? { data:null } : await sb.from('v_status_kendaraan').select('id, pokok_thn').eq('id', x.k.id).maybeSingle();
    const { data: pp } = await sb.from('v_param_pajak').select('*').limit(1);
    const persen = Number(((pp&&pp[0])||{}).opsen_persen||0);
    const pokok = x.pokok || (x.target ? Number(x.target.pkb_pokok||0) || null : null);
    if(x.target){ const { error: eD } = await sb.from('transaksi_pembayaran').delete().eq('id', x.target.id); if(eD) throw new Error(`${x.k.nopol}: ${eD.message}`); }
    const { error } = await sb.from('transaksi_pembayaran').upsert({ kendaraan_id:x.k.id, tgl_bayar:x.bayar, pkb_pokok:pokok, pkb_opsen_pok: (pokok && persen) ? Math.round(pokok*persen) : null, periode:x.bayar.slice(0,7), sumber:'master' }, { onConflict:'kendaraan_id,periode' });
    if(error) throw new Error(`${x.k.nopol}: ${error.message}`);
    if(x.target && String(x.target.tgl_bayar).slice(0,10) !== x.bayar) riwayat.push({ kendaraan_id:x.k.id, opd_id:x.k.opd_id||null, nopol:x.k.nopol, jenis:'tanggal_bayar_berubah', keterangan:`Tanggal bayar disesuaikan dengan master: ${fmtDate(String(x.target.tgl_bayar).slice(0,10))} → ${fmtDate(x.bayar)}`, detail:{ lama:String(x.target.tgl_bayar).slice(0,10), baru:x.bayar }, sumber:'master' });
  };
  if(opsi.bayar) await kerja(rc.bayar, async (x)=>{ await simpanBayar(x, false); hasil.bayar++; });
  if(opsi.sebagian) await kerja(rc.sebagian, async (x)=>{ await simpanBayar(x, true); hasil.sebagian++; });
  const ubahStatus = async (x, statusBaru, tipe, alasan)=>{
    const upd = { status_kendaraan: statusBaru }; if(tipe==='mutasi') upd.tgl_akhir_pkb = x.baru;
    const { error } = await sb.from('kendaraan').update(upd).eq('id', x.k.id);
    if(error) throw new Error(`${x.k.nopol}: ${error.message}. Jalankan sapa_dinas_status_dihapus.sql`);
    await sb.from('riwayat_status').insert({ kendaraan_id:x.k.id, status_lama:x.k.status_kendaraan||'aktif', status_baru:statusBaru, oleh, alasan });
    await logAudit('ubah_status', 'kendaraan', x.k.id, { dari:x.k.status_kendaraan||'aktif', ke:statusBaru, alasan, sumber:'master' });
    hasil[tipe]++;
  };
  if(opsi.hapusNopol) await kerja(rc.hapusNopol, (x)=> ubahStatus(x, 'dihapus', 'hapusNopol', msCatatan('hapusNopol', x)), 4);
  if(opsi.hilang) await kerja(rc.hilang, (x)=> ubahStatus(x, 'dihapus', 'hilang', msCatatan('hilang', x)), 4);
  if(opsi.mutasi) await kerja(rc.mutasi, (x)=> ubahStatus(x, 'mutasi', 'mutasi', msCatatan('mutasi', x)), 4);
  if(riwayat.length){ const { error } = await sb.from('riwayat_kendaraan').insert(riwayat.map(r=>({ ...r, oleh }))); if(error) hasil.galat.push('Riwayat kendaraan tidak tersimpan: '+error.message+' (jalankan sapa_dinas_riwayat_kendaraan.sql)'); }
  try{ await sinkronTindakLanjut(); }catch(e){ console.warn('sinkronTindakLanjut', e); }
  return hasil;
}
function msOpsiDariRencana(rc){ return { tempo:true, bayar:true, sebagian:true, ganti:true, hapusNopol:true, hilang:false, mutasi:false }; }
// ---- tampilan ----
const MS_BARIS = [
  ['tempo','Ubah jatuh tempo','tempo'], ['bayar','Catat / perbarui realisasi sementara (SUDAH BAYAR)','bayar'], ['sebagian','Catat bayar sebagian (tanpa nominal)','sebagian'],
  ['ganti','Ganti nopol (kendaraan yang sama)','ganti'], ['hapusNopol','Hapus nopol (pola X)','hapusNopol'],
  ['hilang','Hapus kendaraan TIDAK DITEMUKAN di SIMPATOR','hilang'], ['mutasi','Mutasi keluar (jatuh tempo ditahan sampai dikonfirmasi)','mutasi']
];
function msContoh(rc){
  const out = [];
  rc.tempo.slice(0,10).forEach(x=> out.push([x.k.nopol,'Jatuh tempo',`${fmtDate(x.lama)} → ${fmtDate(x.baru)}`]));
  rc.bayar.slice(0,8).forEach(x=> out.push([x.k.nopol,'Realisasi sementara',`bayar ${fmtDate(x.bayar)}${x.pokok?' · '+fmtRupiah(x.pokok):''}${x.target?' (menggantikan '+fmtDate(String(x.target.tgl_bayar).slice(0,10))+')':''}`]));
  rc.sebagian.slice(0,4).forEach(x=> out.push([x.k.nopol,'Bayar sebagian',`bayar ${fmtDate(x.bayar)}`]));
  rc.ganti.slice(0,5).forEach(x=> out.push([x.k.nopol,'Ganti nopol','→ '+x.baru]));
  rc.hapusNopol.slice(0,4).forEach(x=> out.push([x.k.nopol,'Hapus nopol','pola X']));
  rc.hilang.slice(0,5).forEach(x=> out.push([x.k.nopol,'Tidak ditemukan','dicek '+fmtDate(x.dicek||msHariIni())]));
  rc.mutasi.slice(0,5).forEach(x=> out.push([x.k.nopol,'Usulan mutasi keluar',`${fmtDate(x.lama)} → ${fmtDate(x.baru)}`]));
  return out.slice(0,40);
}
function msRenderPratinjau(){
  const el = document.getElementById('ms-pratinjau'); if(!el || !msRencana) return;
  const { rc, master, sumber, nama } = msRencana;
  const hit = Object.entries(master.hitung).map(([s,n])=>`${s}: <b>${n}</b>`).join(' · ');
  const pctHilang = master.nBaris ? (master.rows.filter(r=>r.tdkDitemukan).length / master.nBaris * 100) : 0;
  let h = `<div class="small-muted" style="line-height:1.7">Sumber: <b>${escHtml(MS_NAMA[sumber])}</b> · file "${escHtml(nama)}" · sheet "${escHtml(master.sheet)}" · <b>${master.nBaris}</b> baris (${master.rows.length} nopol unik)${master.dicekMax?` · dicek terakhir ${fmtDate(master.dicekMax)}`:''}<br>${hit}<br>`
    + (master.kolomPokok ? `Kolom nominal terbaca: ${escHtml(master.kolomPokok)}` : '<span style="color:#a02020"><b>Kolom nominal PKB di master tidak ditemukan.</b> Realisasi sementara dicatat tanpa nominal, sinkron lainnya tetap jalan.</span>') + '</div>';
  if(pctHilang > 3) h += '<div style="margin:8px 0;padding:8px 10px;background:#fff6d6;border:1px solid #e3c34d;border-radius:8px">Persentase TIDAK DITEMUKAN tinggi ('+pctHilang.toFixed(1)+'%), kemungkinan robot atau situs SIMPATOR bermasalah. Periksa sebelum menghapus.</div>';
  h += '<div style="margin:10px 0;display:grid;gap:6px">' + MS_BARIS.map(([k,label])=>{
    const n = rc[k].length; const cek = msRencana.opsi[k];
    return `<label style="display:flex;gap:8px;align-items:center"><input type="checkbox" data-ms="${k}" ${cek?'checked':''} ${n?'':'disabled'}> <span>${label}: <b>${n}</b></span></label>`;
  }).join('') + '</div>';
  h += `<div class="small-muted">Sudah sesuai: <b>${rc.sama}</b> · sudah berstatus dihapus: <b>${rc.sudahDihapus}</b> · dilewati: <b>${rc.dilewati.length}</b> ${rc.dilewati.length?'<a href="#" onclick="msUnduhLaporan();return false">(unduh laporan .xlsx)</a>':''}</div>`;
  const ct = msContoh(rc);
  if(ct.length) h += `<div style="margin-top:8px;max-height:260px;overflow:auto"><table class="data-table"><thead><tr><th>Nopol</th><th>Perubahan</th><th>Detail</th></tr></thead><tbody>${ct.map(r=>`<tr><td>${escHtml(r[0])}</td><td>${r[1]}</td><td>${r[2]}</td></tr>`).join('')}</tbody></table></div>`;
  h += `<div style="margin-top:10px"><button class="btn btn-sm btn-red" onclick="msKonfirmasiTerapkan()">Terapkan</button></div>`;
  el.innerHTML = h;
  el.querySelectorAll('input[data-ms]').forEach(i=> i.addEventListener('change', ()=>{ msRencana.opsi[i.dataset.ms] = i.checked; }));
}
function msUnduhLaporan(){
  if(!msRencana) return;
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(msRencana.rc.dilewati.map(d=>({ 'Nopol':d.nopol, 'Status master':d.status, 'Alasan dilewati':d.alasan }))), 'Dilewati');
  XLSX.writeFile(wb, 'sinkron_master_dilewati.xlsx');
}
async function msPratinjau(sumber, bufManual, namaManual){
  const st = document.getElementById('drive-status');
  if(msSedangJalan) return; msSedangJalan = true;
  try{
    st.textContent = bufManual ? 'Membaca file…' : `Mengambil ${MS_NAMA[sumber]} dari Google Drive… (file besar bisa memakan waktu)`;
    const f = bufManual ? { buf:bufManual, nama:namaManual } : await msAmbilDrive(sumber);
    await new Promise(r=> setTimeout(r, 20));
    const master = msBaca(f.buf, sumber);
    st.textContent = 'Menyusun rencana…';
    const rc = await msSusunRencana(master, sumber);
    msRencana = { rc, master, sumber, nama: f.nama, opsi: msOpsiDariRencana(rc) };
    st.textContent = '';
    msRenderPratinjau();
  }catch(e){ st.textContent = 'Gagal: '+(e.message||e); }
  finally{ msSedangJalan = false; }
}
async function msKonfirmasiTerapkan(){
  if(!msRencana) return;
  if(!confirm('Pastikan hanya satu tab aplikasi yang terbuka dan sudah mengunduh cadangan data. Terapkan perubahan terpilih sekarang?')) return;
  const { rc, sumber, nama } = msRencana;
  const st = document.getElementById('drive-status'); st.textContent = 'Menerapkan perubahan…';
  // hitung ulang dari data terkini sebelum menyimpan
  let rc2 = rc;
  try{ rc2 = await msSusunRencana(msRencana.master, sumber); }catch(e){ st.textContent = 'Gagal menyusun ulang rencana: '+(e.message||e); return; }
  const h = await msTerapkan(rc2, msRencana.opsi, false);
  msLSset('ms_pernah_manual','1');
  await logAudit('sinkron_master', 'kendaraan', null, { sumber: MS_NAMA[sumber], file: nama, ...h, galat: h.galat.slice(0,5) });
  await simpanPengaturanApp('gdrive_terakhir', JSON.stringify({ waktu:new Date().toISOString(), sumber:MS_NAMA[sumber], nama, hasil:{ ...h, galat:h.galat.length } }));
  const ringkas = ['tempo','bayar','sebagian','ganti','hapusNopol','hilang','mutasi'].filter(k=>h[k]).map(k=>`${k} ${h[k]}`).join(', ') || 'tidak ada perubahan';
  toast(`Sinkron master diterapkan: ${ringkas}${h.gagal?` (${h.gagal} gagal)`:''}.`, h.gagal ? 'error' : 'success');
  st.textContent = h.galat.length ? 'Sebagian gagal: '+h.galat.slice(0,5).join('; ') : '';
  msRencana = null; document.getElementById('ms-pratinjau').innerHTML = '';
  if(typeof loadDashboard==='function') loadDashboard();
  renderSetelanDrive();
}
async function msManualFile(){
  const f = document.getElementById('ms-file').files[0]; if(!f) { toast('Pilih file master terlebih dahulu.', 'error'); return; }
  const sumber = document.getElementById('ms-file-sumber').value;
  await msPratinjau(sumber, await f.arrayBuffer(), f.name);
}
// Otomatis saat aplikasi dibuka: HANYA master pantau. Cek -> toast; "Terapkan otomatis" hanya untuk jatuh tempo + pembayaran, setelah penerapan manual pertama.
async function msOtomatis(){
  if(msLS('ms_cek_otomatis','1') !== '1') return;
  try{
    const cfg = await ambilPengaturanApp(); if(!(cfg.gdrive_script_url||'').trim()) return;
    const f = await msAmbilDrive('pantau');
    const master = msBaca(f.buf, 'pantau');
    const rc = await msSusunRencana(master, 'pantau');
    const pending = rc.tempo.length + rc.bayar.length + rc.sebagian.length;
    const perluSetuju = rc.ganti.length + rc.hapusNopol.length + rc.hilang.length + rc.mutasi.length;
    if(pending && msLS('ms_terapkan_otomatis','1') === '1' && msLS('ms_pernah_manual','0') === '1' && pending <= 300){
      const opsi = { tempo:true, bayar:true, sebagian:false, ganti:false, hapusNopol:false, hilang:false, mutasi:false };
      const h = await msTerapkan(rc, opsi, true);
      await logAudit('sinkron_master', 'kendaraan', null, { sumber: MS_NAMA.pantau + ' (otomatis)', file: f.nama, ...h, galat: h.galat.slice(0,5) });
      toast(`Sinkron master (otomatis): ${h.tempo} jatuh tempo diperbarui, ${h.bayar} pembayaran dicatat.`, 'success');
      if(typeof loadDashboard==='function') loadDashboard();
    } else if(pending || perluSetuju){
      toast(`Sinkron master: ${pending + perluSetuju} perubahan menunggu persetujuan di Pengaturan.`, 'success');
    }
    renderSetelanDrive();
  }catch(e){ /* gagal ambil = diam */ console.warn('sinkron master otomatis:', e.message||e); }
}
async function simpanSetelanDrive(){
  const hasil = await Promise.all([
    simpanPengaturanApp('gdrive_script_url', document.getElementById('drive-script-url').value.trim()),
    simpanPengaturanApp('gdrive_token', document.getElementById('drive-token').value.trim()),
    simpanPengaturanApp('gdrive_file_id', document.getElementById('drive-file-id').value.trim()),
    simpanPengaturanApp('gdrive_file_id_baru', document.getElementById('drive-file-id-baru').value.trim())
  ]);
  msLSset('ms_cek_otomatis', document.getElementById('ms-cek-otomatis').checked ? '1' : '0');
  msLSset('ms_terapkan_otomatis', document.getElementById('ms-terapkan-otomatis').checked ? '1' : '0');
  const err = hasil.find(h=>h.error);
  if(err){ toast('Gagal menyimpan: '+err.error.message+' (jalankan sapa_dinas_sinkron_drive.sql)', 'error'); return; }
  toast('Setelan Google Drive disimpan.', 'success');
}
async function renderSetelanDrive(){
  const st = document.getElementById('drive-status'); if(!st) return;
  const cfg = await ambilPengaturanApp();
  document.getElementById('drive-script-url').value = cfg.gdrive_script_url || '';
  document.getElementById('drive-token').value = cfg.gdrive_token || '';
  document.getElementById('drive-file-id').value = cfg.gdrive_file_id || DRIVE_FILE_BAWAAN;
  document.getElementById('drive-file-id-baru').value = cfg.gdrive_file_id_baru || '';
  document.getElementById('ms-cek-otomatis').checked = msLS('ms_cek_otomatis','1') === '1';
  document.getElementById('ms-terapkan-otomatis').checked = msLS('ms_terapkan_otomatis','1') === '1';
  let info = {}; try{ info = JSON.parse(cfg.gdrive_terakhir||'{}'); }catch(_){}
  const el = document.getElementById('ms-terakhir');
  if(el) el.innerHTML = info.waktu ? `Penerapan terakhir: <b>${new Date(info.waktu).toLocaleString('id-ID')}</b> · ${escHtml(info.sumber||'')} · file "${escHtml(info.nama||'-')}"` : '';
}

/* ---------------- PENGATURAN & PEMUTIHAN ---------------- */
const escHtml = (v)=> String(v==null?'':v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
async function tampilBannerProgram(elId){
  const el = document.getElementById(elId); if(!el) return;
  const { data } = await sb.from('v_pemutihan_aktif').select('*').limit(1);
  const p = data && data[0];
  el.innerHTML = p ? `<div style="background:#ecfdf5;border:1px solid #6ee7b7;border-radius:10px;padding:10px 14px;margin-bottom:12px;font-size:13px"><b>Program pemutihan aktif: ${escHtml(p.nama)}</b> · berlaku ${fmtDate(p.tgl_mulai)} s.d. ${fmtDate(p.tgl_selesai)}. Seluruh perhitungan tagihan memakai program ini.</div>` : '';
}
async function loadPengaturan(){
  tampilBannerProgram('pg-banner');
  renderPengaturanSurat();
  renderSetelanDrive();
  const [prog, tier, par, gol, jen] = await Promise.all([
    sb.from('pemutihan_program').select('*').order('tgl_mulai',{ascending:false}),
    sb.from('pemutihan_diskon_pokok').select('*').order('min_tahun'),
    sb.from('ref_parameter_pajak').select('*').order('kunci'),
    sb.from('ref_golongan_jr').select('*').order('kode'),
    sb.from('ref_jr_jenis_dasar').select('*').order('kode_jenis')
  ]);
  const err = [prog,tier,par,gol,jen].find(x=>x.error);
  if(err){ toast('Gagal memuat pengaturan: '+err.error.message+' (jalankan migrasi SQL terbaru).','error'); return; }
  window._pmTier = tier.data||[]; window._pmProg = prog.data||[];
  const hariIni = new Date().toISOString().slice(0,10);
  document.getElementById('pg-tabel-program').innerHTML = '<thead><tr><th>Nama</th><th>Masa berlaku</th><th>Status</th><th>Penghapusan</th><th>Diskon pokok PKB</th><th>Diskon JR</th><th></th></tr></thead><tbody>' +
    ((prog.data||[]).map(p=>{
      const berlaku = p.aktif && p.tgl_mulai<=hariIni && hariIni<=p.tgl_selesai;
      const hp = [p.hapus_denda_pkb&&'denda PKB',p.hapus_denda_opsen&&'denda opsen',p.hapus_denda_jr&&'denda JR',p.hapus_sanksi_admin&&'sanksi adm.'].filter(Boolean).join(', ')||'-';
      const t = (tier.data||[]).filter(x=>x.program_id===p.id).map(x=>`≥${x.min_tahun} thn: ${Number(x.diskon_persen)}%`).join('; ')||'-';
      return `<tr><td>${escHtml(p.nama)}</td><td>${fmtDate(p.tgl_mulai)} s.d. ${fmtDate(p.tgl_selesai)}</td><td>${berlaku?'<span class="badge badge-sudah">berlaku</span>':(p.aktif?'<span class="badge badge-aktif">aktif, di luar masa</span>':'<span class="badge badge-luar">nonaktif</span>')}</td><td>${hp}</td><td>${t}</td><td>${Number(p.diskon_pokok_jr_persen)}%</td><td style="white-space:nowrap"><button class="btn btn-sm" onclick="bukaProgram('${p.id}')">Ubah</button> <button class="btn btn-sm btn-ghost" onclick="hapusProgram('${p.id}')">Hapus</button></td></tr>`;
    }).join('') || '<tr><td colspan="7" class="small-muted">Belum ada program.</td></tr>') + '</tbody>';
  document.getElementById('pg-tabel-param').innerHTML = '<thead><tr><th>Kunci</th><th>Nilai</th><th>Tanggal</th><th>Keterangan</th><th></th></tr></thead><tbody>' +
    (par.data||[]).map(x=>`<tr data-k="${escHtml(x.kunci)}"><td><code>${escHtml(x.kunci)}</code></td><td><input type="number" step="any" value="${x.nilai==null?'':x.nilai}" style="width:110px"></td><td><input type="date" value="${x.tanggal||''}"></td><td class="small-muted">${escHtml(x.keterangan||'')}</td><td><button class="btn btn-sm" onclick="simpanParam(this)">Simpan</button></td></tr>`).join('') + '</tbody>';
  document.getElementById('pg-tabel-gol').innerHTML = '<thead><tr><th>Kode</th><th>Uraian</th><th>Dasar</th><th>Tarif (Rp)</th><th></th></tr></thead><tbody>' +
    (gol.data||[]).map(x=>`<tr data-k="${escHtml(x.kode)}"><td>${escHtml(x.kode)}</td><td>${escHtml(x.uraian)}</td><td class="small-muted">${escHtml(x.pasal||'')}</td><td><input type="number" step="any" value="${x.tarif}" style="width:110px"></td><td><button class="btn btn-sm" onclick="simpanGol(this)">Simpan</button></td></tr>`).join('') + '</tbody>';
  document.getElementById('pg-tabel-jenis').innerHTML = '<thead><tr><th>Kode jenis</th><th>Jenis dasar</th><th>Keterangan</th><th></th></tr></thead><tbody>' +
    (jen.data||[]).map(x=>`<tr data-k="${escHtml(x.kode_jenis)}"><td>${escHtml(x.kode_jenis)}</td><td><select>${['MOTOR','RODA3','PENUMPANG','BUS','BARANG','TRUK','ALAT_BERAT'].map(o=>`<option${o===x.jenis_dasar?' selected':''}>${o}</option>`).join('')}</select></td><td class="small-muted">${escHtml(x.keterangan||'')}</td><td><button class="btn btn-sm" onclick="simpanJenis(this)">Simpan</button></td></tr>`).join('') +
    `<tr id="jenis-baru"><td><input type="text" placeholder="kode baru" style="width:90px"></td><td><select>${['MOTOR','RODA3','PENUMPANG','BUS','BARANG','TRUK','ALAT_BERAT'].map(o=>`<option>${o}</option>`).join('')}</select></td><td></td><td><button class="btn btn-sm btn-red" onclick="tambahJenis()">Tambah</button></td></tr></tbody>`;
}
async function simpanParam(btn){
  const tr = btn.closest('tr'); const [n,t] = tr.querySelectorAll('input');
  const { error } = await sb.from('ref_parameter_pajak').update({ nilai: n.value===''?null:Number(n.value), tanggal: t.value||null }).eq('kunci', tr.dataset.k);
  if(error) toast('Gagal menyimpan: '+error.message,'error'); else { toast('Parameter '+tr.dataset.k+' disimpan.','success'); logAudit('ubah_parameter','ref_parameter_pajak',null,{kunci:tr.dataset.k,nilai:n.value,tanggal:t.value}); }
}
async function simpanGol(btn){
  const tr = btn.closest('tr'); const v = tr.querySelector('input').value;
  const { error } = await sb.from('ref_golongan_jr').update({ tarif: Number(v) }).eq('kode', tr.dataset.k);
  if(error) toast('Gagal menyimpan: '+error.message,'error'); else { toast('Tarif golongan '+tr.dataset.k+' disimpan.','success'); logAudit('ubah_tarif_jr','ref_golongan_jr',null,{kode:tr.dataset.k,tarif:v}); }
}
async function simpanJenis(btn){
  const tr = btn.closest('tr');
  const { error } = await sb.from('ref_jr_jenis_dasar').update({ jenis_dasar: tr.querySelector('select').value }).eq('kode_jenis', tr.dataset.k);
  if(error) toast('Gagal menyimpan: '+error.message,'error'); else toast('Kode '+tr.dataset.k+' disimpan.','success');
}
async function tambahJenis(){
  const tr = document.getElementById('jenis-baru'); const kode = tr.querySelector('input').value.trim().toUpperCase();
  if(!kode){ toast('Isi kode jenis.','error'); return; }
  const { error } = await sb.from('ref_jr_jenis_dasar').upsert({ kode_jenis: kode, jenis_dasar: tr.querySelector('select').value });
  if(error) toast('Gagal: '+error.message,'error'); else { toast('Kode '+kode+' ditambahkan.','success'); loadPengaturan(); }
}
function barisTier(min, persen){
  return `<tr><td><input type="number" min="1" step="1" value="${min}" style="width:70px"> tahun atau lebih</td><td><input type="number" min="0" max="100" step="0.01" value="${persen}" style="width:80px"> %</td><td><button class="btn btn-sm btn-ghost" type="button" onclick="this.closest('tr').remove()">Hapus</button></td></tr>`;
}
function tambahTier(){ document.getElementById('pm-tier').insertAdjacentHTML('beforeend', barisTier('', 0)); }
function bukaProgram(id){
  const p = id ? (window._pmProg||[]).find(x=>x.id===id) : null;
  const thn = new Date().getFullYear();
  document.getElementById('pm-judul').textContent = p ? 'Ubah program pemutihan' : 'Program pemutihan baru';
  document.getElementById('pm-id').value = p ? p.id : '';
  document.getElementById('pm-nama').value = p ? p.nama : '';
  document.getElementById('pm-mulai').value = p ? p.tgl_mulai : `${thn}-01-01`;
  document.getElementById('pm-selesai').value = p ? p.tgl_selesai : `${thn}-12-31`;
  document.getElementById('pm-aktif').checked = p ? p.aktif : true;
  document.getElementById('pm-h-pkb').checked = p ? p.hapus_denda_pkb : true;
  document.getElementById('pm-h-opsen').checked = p ? p.hapus_denda_opsen : true;
  document.getElementById('pm-h-jr').checked = p ? p.hapus_denda_jr : true;
  document.getElementById('pm-h-sanksi').checked = p ? p.hapus_sanksi_admin : false;
  document.getElementById('pm-jr').value = p ? p.diskon_pokok_jr_persen : 0;
  document.getElementById('pm-opsen').checked = p ? p.diskon_ikut_opsen : false;
  document.getElementById('pm-catatan').value = p ? (p.catatan||'') : '';
  const tiers = p ? (window._pmTier||[]).filter(x=>x.program_id===p.id) : [{min_tahun:1,diskon_persen:2},{min_tahun:3,diskon_persen:3}];
  document.getElementById('pm-tier').innerHTML = '<thead><tr><th>Mulai</th><th>Diskon pokok PKB</th><th></th></tr></thead><tbody>'+tiers.map(t=>barisTier(t.min_tahun,Number(t.diskon_persen))).join('')+'</tbody>';
  document.getElementById('modal-pm').classList.remove('hidden');
}
async function simpanProgram(){
  const nama = document.getElementById('pm-nama').value.trim();
  const mulai = document.getElementById('pm-mulai').value, selesai = document.getElementById('pm-selesai').value;
  if(!nama || !mulai || !selesai){ toast('Nama dan masa berlaku wajib diisi.','error'); return; }
  if(selesai < mulai){ toast('Tanggal selesai harus setelah tanggal mulai.','error'); return; }
  const tiers = [...document.querySelectorAll('#pm-tier tbody tr')].map(tr=>{ const [a,b]=tr.querySelectorAll('input'); return { min_tahun:parseInt(a.value), diskon_persen:Number(b.value) }; }).filter(t=>t.min_tahun>=1 && t.diskon_persen>=0 && t.diskon_persen<=100);
  if(new Set(tiers.map(t=>t.min_tahun)).size !== tiers.length){ toast('Ada tingkat dengan jumlah tahun yang sama.','error'); return; }
  const body = {
    nama, tgl_mulai:mulai, tgl_selesai:selesai, aktif:document.getElementById('pm-aktif').checked,
    hapus_denda_pkb:document.getElementById('pm-h-pkb').checked, hapus_denda_opsen:document.getElementById('pm-h-opsen').checked,
    hapus_denda_jr:document.getElementById('pm-h-jr').checked, hapus_sanksi_admin:document.getElementById('pm-h-sanksi').checked,
    diskon_pokok_jr_persen:Number(document.getElementById('pm-jr').value||0), diskon_ikut_opsen:document.getElementById('pm-opsen').checked,
    catatan:document.getElementById('pm-catatan').value.trim()||null
  };
  let id = document.getElementById('pm-id').value;
  if(id){ const { error } = await sb.from('pemutihan_program').update(body).eq('id', id); if(error){ toast('Gagal: '+error.message,'error'); return; } }
  else { const { data, error } = await sb.from('pemutihan_program').insert(body).select().single(); if(error){ toast('Gagal: '+error.message,'error'); return; } id = data.id; }
  const del = await sb.from('pemutihan_diskon_pokok').delete().eq('program_id', id);
  if(del.error){ toast('Gagal memperbarui tingkat diskon: '+del.error.message,'error'); return; }
  if(tiers.length){ const ins = await sb.from('pemutihan_diskon_pokok').insert(tiers.map(t=>({...t, program_id:id}))); if(ins.error){ toast('Gagal menyimpan tingkat diskon: '+ins.error.message,'error'); return; } }
  document.getElementById('modal-pm').classList.add('hidden');
  toast('Program pemutihan disimpan.','success'); logAudit('simpan_pemutihan','pemutihan_program',id,{nama,mulai,selesai});
  loadPengaturan();
}
async function hapusProgram(id){
  if(!confirm('Hapus program pemutihan ini beserta tingkat diskonnya?')) return;
  const { error } = await sb.from('pemutihan_program').delete().eq('id', id);
  if(error) toast('Gagal: '+error.message,'error'); else { toast('Program dihapus.','success'); loadPengaturan(); }
}


const SURAT_FIELD = [['kota','Kota','t'],['sifat','Sifat surat','t'],['jabatan','Jabatan penandatangan','t'],['nama_pejabat','Nama pejabat (kosong = ${nama_pengirim})','t'],['nip','NIP','t'],['batas_hari','Batas pelunasan (hari kalender)','n'],['paragraf1','Paragraf 1','a'],['paragraf2','Paragraf 2','a'],['paragraf3','Paragraf 3 (opsional)','a'],['penutup','Penutup','a']];
async function renderPengaturanSurat(){
  const box = document.getElementById('pg-surat-box'); if(!box) return;
  let html = '';
  for(const jenis of ['SPJT','STPD','PEMUTAKHIRAN']){
    const st = await muatSetelanSurat(jenis); const baw = SURAT_BAWAAN[jenis];
    html += `<div data-jenis="${jenis}" style="border:1px solid var(--border);border-radius:10px;padding:12px;margin-bottom:12px"><b>${SURAT_LABEL[jenis]}</b>` +
      SURAT_FIELD.map(([k,lb,tp])=>{
        const val = (st[k]===baw[k] && k!=='nama_pejabat' && k!=='paragraf3') ? '' : st[k];
        const ph = escHtml(baw[k]||'');
        return `<div class="field" style="margin-top:8px"><label>${lb}</label>` + (tp==='a'
          ? `<textarea data-k="${k}" rows="${k==='paragraf2'?6:3}" placeholder="${ph}" style="width:100%;padding:8px;border:1px solid var(--border);border-radius:8px;font:inherit">${escHtml(val)}</textarea>`
          : `<input data-k="${k}" type="${tp==='n'?'number':'text'}" value="${escHtml(val)}" placeholder="${ph}">`) + '</div>';
      }).join('') +
      `<div class="field"><label><input type="checkbox" data-k="lampiran_rincian" ${st.lampiran_rincian?'checked':''}> Lampiran memuat rincian tagihan pajak (bawaan)</label></div>
       <button class="btn btn-sm btn-red" onclick="simpanSetelanSurat('${jenis}')">Simpan setelan ${jenis}</button></div>`;
  }
  box.innerHTML = html;
}
async function simpanSetelanSurat(jenis){
  const kotak = document.querySelector(`#pg-surat-box [data-jenis="${jenis}"]`); const data = {};
  kotak.querySelectorAll('[data-k]').forEach(el=>{ data[el.dataset.k] = el.type==='checkbox' ? el.checked : el.value.trim(); });
  const { error } = await sb.from('pengaturan_surat').upsert({ jenis, data, updated_at: new Date().toISOString() }, { onConflict:'jenis' });
  if(error) toast('Gagal menyimpan: '+error.message+' (jalankan migrasi SQL terbaru).','error');
  else { toast('Setelan '+jenis+' disimpan.','success'); logAudit('ubah_setelan_surat','pengaturan_surat',null,{ jenis }); }
}
