/* ---------------- STATISTIK ---------------- */
let chartRealisasi, chartOpsen, chartSpjtBayar;
async function loadStatistik(){
  const { data: bulanan, error: errBulanan } = await sb.from('v_realisasi_bulanan').select('*').order('periode');
  if(errBulanan) toast('Gagal memuat realisasi: '+errBulanan.message, 'error');
  const rows = bulanan || [];
  const labels = rows.map(r=>r.periode);
  const totals = rows.map(r=>Number(r.total_realisasi));

  const pokokPerBulan = rows.map(r=>Number(r.total_pkb_pokok||0));
  const opsenPerBulan = rows.map(r=>Number(r.total_opsen||0));
  const ctx1 = document.getElementById('chart-realisasi');
  if(chartRealisasi) chartRealisasi.destroy();
  chartRealisasi = new Chart(ctx1, {
    type: 'bar',
    data: { labels, datasets: [
      { label: 'Pokok PKB', data: pokokPerBulan, backgroundColor: '#7a1c1c' },
      { label: 'Opsen (66%)', data: opsenPerBulan, backgroundColor: '#c9a227' }
    ] },
    options: { plugins:{legend:{display:true}}, scales:{ x:{ stacked:true }, y:{ stacked:true, ticks:{ callback:v=>(v/1e6).toFixed(0)+'jt' } } } }
  });

  const totalPokok = rows.reduce((s,r)=>s+Number(r.total_pkb_pokok||0),0);
  const totalOpsen = rows.reduce((s,r)=>s+Number(r.total_opsen||0),0);
  const ctx2 = document.getElementById('chart-opsen');
  if(chartOpsen) chartOpsen.destroy();
  chartOpsen = new Chart(ctx2, {
    type: 'doughnut',
    data: { labels:['Pokok PKB','Opsen (66%)'], datasets:[{ data:[totalPokok, totalOpsen], backgroundColor:['#7a1c1c','#c9a227'] }] },
  });

  const { data: efekt } = await sb.from('v_efektivitas_spjt').select('*').single();
  document.getElementById('stat-efektivitas').textContent = efekt ? efekt.persentase_efektivitas+'%' : '...';

  const suratDiserahkan = await fetchAllRows(()=> sb.from('v_surat_spjt_bayar').select('id, jenis, tgl_bayar_setelah_surat'));
  const totalDiserahkan = (suratDiserahkan||[]).length;
  const totalBayarSetelahSurat = (suratDiserahkan||[]).filter(s=>s.tgl_bayar_setelah_surat).length;
  const totalBelumBayarSetelahSurat = totalDiserahkan - totalBayarSetelahSurat;
  document.getElementById('spjt-total-diserahkan').textContent = totalDiserahkan;
  document.getElementById('spjt-total-bayar').textContent = totalBayarSetelahSurat;
  document.getElementById('spjt-total-belum-bayar').textContent = totalBelumBayarSetelahSurat;
  [['SPJT','spjt-rinci-spjt'],['PEMUTAKHIRAN','spjt-rinci-mut']].forEach(([j,id])=>{
    const l = (suratDiserahkan||[]).filter(x=>x.jenis===j); document.getElementById(id).textContent = l.filter(x=>x.tgl_bayar_setelah_surat).length+' / '+l.length;
  });

  const ctxSpjt = document.getElementById('chart-spjt-bayar');
  if(chartSpjtBayar) chartSpjtBayar.destroy();
  chartSpjtBayar = new Chart(ctxSpjt, {
    type: 'doughnut',
    data: { labels:['Bayar','Belum bayar'], datasets:[{ data:[totalBayarSetelahSurat, totalBelumBayarSetelahSurat], backgroundColor:['#1b7a3d','#b3261e'] }] },
  });

  if(rows.length>=2){
    const last = totals[totals.length-1], prev = totals[totals.length-2];
    const pct = prev ? Math.round(((last-prev)/prev)*100) : 0;
    document.getElementById('stat-yoy').textContent = (pct>=0?'+':'')+pct+'%';
  }

  const now = new Date(); const in30 = new Date(); in30.setDate(now.getDate()+30);
  const { data: proyeksi } = await sb.from('kendaraan').select('id, jumlah_pkb, bea_pkb_pok')
    .eq('status_kendaraan','aktif').gte('tgl_akhir_pkb', now.toISOString().slice(0,10)).lte('tgl_akhir_pkb', in30.toISOString().slice(0,10));
  const jml = (proyeksi||[]).length;
  const nominal = (proyeksi||[]).reduce((s,r)=>s+Number(r.jumlah_pkb||r.bea_pkb_pok||0),0);
  document.getElementById('stat-proyeksi').textContent = jml + ' unit (' + fmtRupiah(nominal) + ')';
  await renderJatuhTempoBulanan();
}

let chartJatuhTempo;
async function renderJatuhTempoBulanan(){
  const namaBulan = ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
  const data = await fetchAllRows(()=> sb.from('v_status_ringan').select('id, tgl_akhir_pkb, status_bayar').not('tgl_akhir_pkb','is',null));
  const agg = namaBulan.map(()=>({ total:0, bayar:0, belum:0 }));
  const tahunIni = new Date().getFullYear();
  (data||[]).forEach(r=>{
    if(r.status_bayar==='Luar Daerah') return;
    const d = new Date(r.tgl_akhir_pkb+'T00:00:00');
    const a = agg[d.getMonth()]; a.total++;
    // Sudah bayar = status Sudah Bayar, atau masa berlaku PKB sudah pindah ke tahun depan.
    if(r.status_bayar==='Sudah Bayar' || d.getFullYear() > tahunIni) a.bayar++;
    else a.belum++;
  });
  document.getElementById('jt-bulanan-tbody').innerHTML = agg.map((a,i)=>{
    const pct = a.total ? Math.round(100*a.bayar/a.total) : 0;
    return `<tr><td>${namaBulan[i]}</td><td style="text-align:right">${a.total}</td><td style="text-align:right;color:#1b7a3d;font-weight:600">${a.bayar}</td><td style="text-align:right;color:#b3261e;font-weight:600">${a.belum}</td><td style="text-align:right;font-weight:700">${a.total? pct+'%' : '-'}</td></tr>`;
  }).join('');
  const ctx = document.getElementById('chart-jatuh-tempo');
  if(chartJatuhTempo) chartJatuhTempo.destroy();
  chartJatuhTempo = new Chart(ctx, {
    type: 'bar',
    data: { labels: namaBulan.map(n=>n.slice(0,3)), datasets: [
      { label:'Sudah bayar', data: agg.map(a=>a.bayar), backgroundColor:'#1b7a3d' },
      { label:'Belum bayar', data: agg.map(a=>a.belum), backgroundColor:'#b3261e' }
    ] },
    options: { plugins:{legend:{display:true}}, scales:{ x:{stacked:true}, y:{stacked:true, beginAtZero:true} } }
  });
}

/* ---------------- SURAT SPJT ---------------- */
async function loadSurat(){
  const { data: perluSpjt } = await sb.from('v_perlu_spjt_opd').select('*').order('jumlah_perlu_spjt', {ascending:false});
  const tbodyPerlu = document.getElementById('perlu-spjt-tbody');
  tbodyPerlu.innerHTML = (perluSpjt||[]).map(o=>`
    <tr>
      <td style="cursor:pointer" onclick="openOpdDetail('${o.opd_id}',${qa(o.nama_opd)})">${o.nama_opd}</td>
      <td><span class="badge badge-aktif">${o.jumlah_perlu_spjt}</span></td>
      <td><span class="badge badge-sudah">${o.sudah_diserahkan}</span></td>
      <td><span class="badge badge-belum">${o.jumlah_perlu_spjt - o.sudah_diserahkan}</span></td>
      <td><button class="btn btn-sm btn-red" onclick="generateSuratOpd('${o.opd_id}',${qa(o.nama_opd)})">Buat surat</button></td>
    </tr>`).join('') || '<tr><td colspan="5" class="small-muted" style="padding:16px">Tidak ada OPD yang perlu SPJT saat ini.</td></tr>';

}
// Riwayat surat (SPJT, STPD, Pemutakhiran) dikelompokkan per nomor surat (satu surat = satu OPD, banyak kendaraan).
// Dua status yang dipakai pengguna: "Sudah dibuat" (draft/dicetak) dan "Sudah diterima" (diserahkan/ditindaklanjuti, tgl_serah = tanggal terima).
const SPJT_DITERIMA = ['diserahkan','ditindaklanjuti'];
const NAMA_JENIS_SURAT = { SPJT:'SPJT', STPD:'STPD', PEMUTAKHIRAN:'Pemutakhiran' };
let riwayatSuratGrup = [];
async function muatRiwayatSurat(){
  const tbody = document.getElementById('riwayat-tbody');
  tbody.innerHTML = '<tr><td colspan="8" class="small-muted" style="padding:16px">Memuat…</td></tr>';
  try{ await sinkronTindakLanjut(); }catch(e){ console.warn('sinkronTindakLanjut', e); }
  const { data, error } = await sb.from('surat_spjt').select('id, nomor_surat, jenis, status_workflow, tgl_draft, tgl_serah, created_at, kendaraan(nopol, opd(nama))').order('created_at', {ascending:false}).limit(5000);
  if(error){ tbody.innerHTML = `<tr><td colspan="8">Gagal memuat: ${error.message} (jalankan sapa_dinas_riwayat_surat.sql)</td></tr>`; return; }
  const peta = new Map();
  (data||[]).forEach(r=>{
    const key = r.nomor_surat || ('draft-'+r.id);
    if(!peta.has(key)) peta.set(key, { nomor: r.nomor_surat || '(tanpa nomor)', jenis: r.jenis || 'SPJT', opd: r.kendaraan?.opd?.nama || '-', tglBuat: r.tgl_draft || r.created_at, baris: [] });
    peta.get(key).baris.push(r);
  });
  riwayatSuratGrup = [...peta.values()];
  tampilRiwayatSurat();
}
function tampilRiwayatSurat(){
  const tbody = document.getElementById('riwayat-tbody');
  const cari = (document.getElementById('riwayat-cari').value||'').trim().toLowerCase();
  const fj = document.getElementById('riwayat-filter-jenis').value;
  const fs = document.getElementById('riwayat-filter-status').value;
  const today = new Date().toISOString().slice(0,10);
  const baris = [];
  riwayatSuratGrup.forEach((g,i)=>{
    const diterima = g.baris.filter(r=>SPJT_DITERIMA.includes(r.status_workflow)).length;
    const tl = g.baris.filter(r=>r.status_workflow==='ditindaklanjuti').length;
    const n = g.baris.length;
    if(fj && g.jenis!==fj) return;
    if(fs==='tindak' && !tl) return;
    if(fs==='diterima' && diterima!==n) return;
    if(fs==='dibuat' && diterima===n) return;
    if(cari && !(g.nomor.toLowerCase().includes(cari) || g.opd.toLowerCase().includes(cari))) return;
    const tglTerima = g.baris.map(r=>r.tgl_serah).filter(Boolean).sort().pop();
    let badge, aksi;
    const lencanaTl = tl ? ` <span class="badge badge-sudah">Ditindaklanjuti ${tl}/${n}</span>` : '';
    if(diterima===n){
      badge = '<span class="badge badge-sudah">'+(tl===n ? 'Ditindaklanjuti' : 'Sudah diterima')+'</span>'+(tl && tl!==n ? lencanaTl : '');
      aksi = `<button class="btn btn-sm" onclick="ubahStatusSpjt(${i},'dibuat')">Kembalikan ke sudah dibuat</button>`;
    } else {
      badge = diterima ? `<span class="badge badge-aktif">Sebagian diterima (${diterima}/${n})</span>` : '<span class="badge badge-aktif">Sudah dibuat</span>';
      badge += lencanaTl;
      aksi = `<input type="date" id="tglterima-${i}" value="${today}" style="width:140px;margin-right:4px"><button class="btn btn-sm btn-teal" onclick="ubahStatusSpjt(${i},'diterima')">Tandai sudah diterima</button>`
        + (diterima ? ` <button class="btn btn-sm" onclick="ubahStatusSpjt(${i},'dibuat')">Kembalikan</button>` : '');
    }
    const detail = g.baris.map(r=>`${r.kendaraan?.nopol||'-'} (${r.status_workflow==='ditindaklanjuti'?'ditindaklanjuti':SPJT_DITERIMA.includes(r.status_workflow)?'diterima':'dibuat'})`).join(', ');
    baris.push(`<tr>
      <td><span class="badge badge-luar">${NAMA_JENIS_SURAT[g.jenis]||g.jenis}</span></td>
      <td>${g.nomor}</td><td>${g.opd}</td>
      <td><details><summary>${n} kendaraan</summary><div class="small-muted" style="max-width:340px;white-space:normal">${detail}</div></details></td>
      <td>${fmtDate(g.tglBuat)}</td><td>${badge}</td><td>${diterima ? fmtDate(tglTerima) : '-'}</td><td>${aksi}</td></tr>`);
  });
  tbody.innerHTML = baris.join('') || '<tr><td colspan="8" class="small-muted" style="padding:16px">Belum ada surat.</td></tr>';
}
async function ubahStatusSpjt(i, ke){
  const g = riwayatSuratGrup[i]; if(!g) return;
  let upd;
  if(ke==='diterima'){
    const tgl = (document.getElementById('tglterima-'+i)||{}).value;
    if(!tgl){ toast('Isi tanggal diterima terlebih dahulu.', 'error'); return; }
    upd = { status_workflow:'diserahkan', tgl_serah: new Date(tgl+'T00:00:00').toISOString() };
  } else {
    upd = { status_workflow:'draft', tgl_serah:null, tgl_tindak_lanjut:null };
  }
  const ids = (ke==='diterima' ? g.baris.filter(r=>r.status_workflow!=='ditindaklanjuti') : g.baris).map(r=>r.id);
  for(let k=0;k<ids.length;k+=200){
    const { error } = await sb.from('surat_spjt').update(upd).in('id', ids.slice(k,k+200));
    if(error){ toast('Gagal mengubah status surat: '+error.message, 'error'); return; }
  }
  logAudit('update_status_surat', 'surat_spjt', ids[0], { nomor: g.nomor, ke, jumlah: ids.length });
  toast(ke==='diterima' ? 'Surat ditandai sudah diterima.' : 'Status dikembalikan ke sudah dibuat.', 'success');
  muatRiwayatSurat();
}


/* Tindak lanjut otomatis: surat (semua jenis) berstatus "ditindaklanjuti" bila kendaraannya sudah bayar sesudah surat dibuat
   (realisasi bulanan / hasil sinkron master) atau statusnya sudah berubah (rusak, lelang, dihapus, mutasi, nopol berubah, pindah OPD, dst). */
async function sinkronTindakLanjut(){
  const surat = await fetchAllRows(()=> sb.from('surat_spjt').select('id, kendaraan_id, tgl_draft, created_at').neq('status_workflow','ditindaklanjuti'));
  if(!surat.length) return 0;
  const ids = [...new Set(surat.map(s=>s.kendaraan_id).filter(Boolean))];
  const bayar = new Map(), kend = new Map(), ubah = new Map();
  const tambah = (m, id, v)=>{ if(!m.has(id)) m.set(id, []); m.get(id).push(v); };
  for(let i=0;i<ids.length;i+=100){
    const part = ids.slice(i,i+100);
    const [t, k, rs, rk] = await Promise.all([
      fetchAllRows(()=> sb.from('transaksi_pembayaran').select('id, kendaraan_id, tgl_bayar, sumber').in('kendaraan_id', part)),
      fetchAllRows(()=> sb.from('kendaraan').select('id, status_kendaraan').in('id', part)),
      fetchAllRows(()=> sb.from('riwayat_status').select('id, kendaraan_id, tanggal, status_baru').in('kendaraan_id', part)),
      fetchAllRows(()=> sb.from('riwayat_kendaraan').select('id, kendaraan_id, tanggal, jenis').in('kendaraan_id', part)),
    ]);
    t.forEach(x=> tambah(bayar, x.kendaraan_id, { tgl:String(x.tgl_bayar).slice(0,10), master:x.sumber==='master' }));
    k.forEach(x=> kend.set(x.id, x.status_kendaraan));
    rs.filter(x=> x.status_baru && x.status_baru!=='aktif').forEach(x=> tambah(ubah, x.kendaraan_id, String(x.tanggal).slice(0,10)));
    rk.filter(x=> x.jenis!=='tanggal_bayar_berubah').forEach(x=> tambah(ubah, x.kendaraan_id, String(x.tanggal).slice(0,10)));
  }
  const hariIni = new Date().toISOString().slice(0,10);
  const kurang = (d, n)=> new Date(new Date(d+'T00:00:00Z').getTime() - n*86400000).toISOString().slice(0,10);
  const perTgl = new Map();
  surat.forEach(s=>{
    const tg = String(s.tgl_draft || s.created_at).slice(0,10);
    let tl = null;
    for(const b of (bayar.get(s.kendaraan_id)||[])){ if(b.tgl >= (b.master ? kurang(tg,45) : tg)){ if(!tl || b.tgl < tl) tl = b.tgl; } }
    if(!tl){ const u = (ubah.get(s.kendaraan_id)||[]).filter(d=> d >= tg).sort()[0]; if(u) tl = u; }
    if(!tl && kend.has(s.kendaraan_id) && kend.get(s.kendaraan_id) !== 'aktif') tl = hariIni;
    if(tl) tambah(perTgl, tl, s.id);
  });
  let n = 0;
  for(const [tgl, daftar] of perTgl){
    for(let i=0;i<daftar.length;i+=200){
      const { error } = await sb.from('surat_spjt').update({ status_workflow:'ditindaklanjuti', tgl_tindak_lanjut: tgl+'T00:00:00Z' }).in('id', daftar.slice(i,i+200));
      if(error) throw new Error(error.message);
      n += Math.min(200, daftar.length - i);
    }
  }
  if(n) logAudit('tindak_lanjut_otomatis', 'surat_spjt', null, { jumlah:n });
  return n;
}

// Pustaka docx dimuat dari CDN; bila gagal saat halaman dibuka, coba muat ulang dari sumber cadangan.
async function ensureDocx(){
  if(typeof docx !== 'undefined') return;
  const urls = ['https://cdn.jsdelivr.net/npm/docx@8.5.0/build/index.umd.js','https://unpkg.com/docx@8.5.0/build/index.umd.js'];
  for(const u of urls){
    try{
      await new Promise((res,rej)=>{ const el=document.createElement('script'); el.src=u; el.onload=res; el.onerror=rej; document.head.appendChild(el); });
      if(typeof docx !== 'undefined') return;
    }catch(e){ /* coba sumber berikutnya */ }
  }
}
