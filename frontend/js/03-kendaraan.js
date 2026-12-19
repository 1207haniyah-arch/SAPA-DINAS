/* ---------------- KENDARAAN ---------------- */
async function loadKendaraan(reset){
  if(reset){ kendaraanOffset = 0; tampilBannerProgram('kend-banner'); }
  const search = document.getElementById('kendaraan-search').value.trim();
  const statusFilter = document.getElementById('kendaraan-filter-status').value;
  // Halaman dihitung di database hanya untuk 50 kendaraan yang tampil (kendaraan_halaman); bila migrasi belum dijalankan, pakai cara lama.
  let { data, error } = await sb.rpc('kendaraan_halaman', { p_search: search||null, p_status: statusFilter||null, p_offset: kendaraanOffset, p_limit: KENDARAAN_PAGE_SIZE });
  if(!error){
    const namaOpd = {}; (opdList||[]).forEach(o=> namaOpd[o.id] = o.nama);
    data = (data||[]).map(r=> Object.assign(r, { opd: r.opd_id ? { nama: namaOpd[r.opd_id] || '-' } : null }));
  } else if(/kendaraan_halaman|PGRST202|schema cache/i.test(error.message||error.code||'')){
    let query = sb.from('v_status_kendaraan').select('*, opd(nama)').order('tgl_akhir_pkb', {ascending:true}).range(kendaraanOffset, kendaraanOffset+KENDARAAN_PAGE_SIZE-1);
    if(search) query = query.or(`nopol.ilike.%${search}%,atas_nama.ilike.%${search}%`);
    if(statusFilter) query = query.eq('status_bayar', statusFilter);
    ({ data, error } = await query);
  }
  const tbody = document.getElementById('kendaraan-tbody');
  if(error){ tbody.innerHTML = `<tr><td colspan="18">Gagal memuat: ${error.message}</td></tr>`; return; }
  await muatSuratTerakhir((data||[]).map(r=>r.id));
  const rows = (data||[]).map(rowToHtml).join('');
  if(reset) tbody.innerHTML = rows || '<tr><td colspan="18" class="small-muted" style="padding:16px">Tidak ada data.</td></tr>';
  else tbody.insertAdjacentHTML('beforeend', rows);
  kendaraanOffset += KENDARAAN_PAGE_SIZE;
}
// Tagihan yang ditampilkan: kendaraan Belum Bayar, atau yang masa pajak barunya sudah terbuka (H-60).
const kendaraanCache = {};
function tagihanTampil(r){
  if(r.status_bayar==='Luar Daerah') return 0;
  return (r.status_bayar==='Belum Bayar' || r.masa_baru_terbuka) ? Math.round(Number(r.spjt_total||0)) : 0;
}
async function openRincianTagihan(id){
  const r = kendaraanCache[id]; if(!r) return;
  const rp = (n)=> fmtRupiah(Math.round(Number(n||0)));
  const tahunTunggak = Number(r.jumlah_tahun_tunggakan||0);
  const pm = !!r.pm_id;
  document.getElementById('rincian-judul').textContent = 'Rincian tagihan · '+r.nopol;
  document.querySelector('#modal-rincian .modal').style.maxWidth = '980px';
  const box = document.getElementById('rincian-isi');
  const kepala = `
    <div class="small-muted" style="margin-bottom:8px">${r.opd?.nama||'-'} · ${r.atas_nama||'-'}<br>
      Jatuh tempo ${fmtDate(r.tgl_akhir_pkb)} · ${r.status_bayar} · ${tahunTunggak} tahun tunggakan${r.masa_baru_terbuka?' + masa pajak baru (sudah terbuka)':''}<br>
      NJKB ${r.njkb ? rp(r.njkb)+' (bobot '+r.bobot_njkb+')' : 'belum cocok tabel NJKB (pokok dari data BPKAD)'} · Pokok PKB per tahun ${rp(r.pokok_thn)}<br>
      Golongan Jasa Raharja: <b>${r.jr_golongan||'-'}</b> ${r.jr_golongan_uraian?'— '+r.jr_golongan_uraian:''}
      ${r.jr_asumsi ? `<br><span style="color:#b45309">Asumsi: ${r.jr_asumsi}</span>` : ''}</div>
    ${pm ? `<div style="background:#ecfdf5;border:1px solid #6ee7b7;border-radius:8px;padding:8px 10px;margin-bottom:8px;font-size:13px"><b>${r.pm_nama}</b> (berlaku ${fmtDate(r.pm_mulai)} s.d. ${fmtDate(r.pm_selesai)}) — diskon pokok PKB ${Number(r.pm_diskon_pkb||0)}%</div>`:''}
    <div id="rincian-tahun" class="small-muted">Memuat rincian per tahun…</div>`;
  box.innerHTML = kepala;
  document.getElementById('modal-rincian').classList.remove('hidden');
  const { data, error } = await sb.rpc('rincian_tagihan', { p_id: id });
  const tgt = document.getElementById('rincian-tahun');
  if(!tgt) return;
  if(error){ tgt.textContent = 'Gagal memuat rincian per tahun: '+error.message; return; }
  const rows = data||[];
  const kol = [['pokok_pkb','Pokok PKB'],['denda_pkb','Denda PKB'],['opsen','Opsen'],['denda_opsen','Denda Opsen'],['swdkllj','Pokok JR'],['kartu_dana','Kartu Dana'],['denda_jr','Denda JR']];
  const jml = (k)=> rows.reduce((a,x)=>a+Number(x[k]||0),0);
  const head = '<tr><th>Jatuh tempo</th><th>Telat (hari)</th>'+kol.map(k=>`<th style="text-align:right">${k[1]}</th>`).join('')+'</tr>';
  const body = rows.map(x=>`<tr><td>${fmtDate(x.jatuh_tempo)}${x.dlm_pkb?'':' <span class="small-muted">(PKB di luar batas)</span>'}${x.dlm_jr?'':' <span class="small-muted">(JR di luar batas)</span>'}</td><td>${x.hari_telat>0?x.hari_telat:0}</td>${kol.map(k=>`<td style="text-align:right">${rp(x[k[0]])}</td>`).join('')}</tr>`).join('');
  const foot = '<tr style="font-weight:700"><td colspan="2">Jumlah tahun tunggakan (normal)</td>'+kol.map(k=>`<td style="text-align:right">${rp(jml(k[0]))}</td>`).join('')+'</tr>';
  const footPm = pm ? '<tr style="font-weight:700;color:#047857"><td colspan="2">Setelah pemutihan</td>'+kol.map(k=>`<td style="text-align:right">${rp(jml(k[0]+'_pm'))}</td>`).join('')+'</tr>' : '';
  const baris = (label, val, tebal, warna)=> `<tr><td${tebal?' style="font-weight:700"':''}>${label}</td><td style="text-align:right${tebal?';font-weight:700':''}${warna?';color:'+warna:''}">${val}</td></tr>`;
  const n = (k)=> Number(r[k]||0);
  const ringkas = `
    <h4 style="margin:14px 0 6px">Ringkasan tagihan (komponen lampiran)</h4>
    <table class="data-table"><thead><tr><th>Komponen</th><th style="text-align:right">Normal</th>${pm?'<th style="text-align:right">Potongan</th><th style="text-align:right">Setelah pemutihan</th>':''}</tr></thead><tbody>
    ${[
      ['Pokok PKB','n_spjt_pokok','spjt_pokok'],['Denda PKB (termasuk sanksi administratif)','n_spjt_denda_pkb','spjt_denda_pkb'],['Opsen PKB','n_spjt_opsen','spjt_opsen'],['Denda Opsen','n_spjt_denda_opsen','spjt_denda_opsen'],
      ['Pokok JR (SWDKLLJ + kartu dana)','n_spjt_swdkllj','spjt_swdkllj'],['Denda JR','n_spjt_denda_jr','spjt_denda_jr'],['STNK','spjt_stnk','spjt_stnk'],['Plat nomor','spjt_plat','spjt_plat']
    ].map(([lb,kn,kf])=>`<tr><td>${lb}</td><td style="text-align:right">${rp(r[kn]!=null?r[kn]:r[kf])}</td>${pm?`<td style="text-align:right">${rp((r[kn]!=null?n(kn):n(kf))-n(kf))}</td><td style="text-align:right">${rp(r[kf])}</td>`:''}</tr>`).join('')}
    <tr style="font-weight:700"><td>Jumlah</td><td style="text-align:right">${rp(pm?r.spjt_total_normal:r.spjt_total)}</td>${pm?`<td style="text-align:right">${rp(r.potongan_total)}</td><td style="text-align:right">${rp(r.spjt_total)}</td>`:''}</tr>
    </tbody></table>`;
  tgt.className=''; tgt.innerHTML = `<h4 style="margin:6px 0">Rincian per tahun tunggakan</h4><div style="overflow-x:auto"><table class="data-table"><thead>${head}</thead><tbody>${body}${foot}${footPm}</tbody></table></div>
    <div class="small-muted" style="margin-top:4px">Sanksi administratif dikenakan satu kali per kendaraan dan tidak masuk tabel per tahun (lihat ringkasan). Kartu dana dihitung per tahun tagihan.</div>${ringkas}
    ${tagihanTampil(r)===0 ? '<div class="small-muted" style="margin-top:8px">Kendaraan ini belum punya tagihan berjalan (sudah bayar / belum jatuh tempo); angka di atas hanya komponen yang sudah terbuka.</div>' : ''}`;
}
// Label status dan tanggal pembayaran (dipakai di Data kendaraan dan Detail OPD).
function pillStatus(st){
  const m = { 'Sudah Bayar':['pill-sudah','ti-circle-check','Sudah Bayar'], 'Belum Bayar':['pill-belum','ti-circle-x','Belum Bayar'], 'Masih Aktif':['pill-aktif','ti-clock','Masih Aktif'], 'Luar Daerah':['pill-luar','ti-map-pin','Luar Daerah'] }[st] || ['pill-aktif','ti-clock', st||'-'];
  return `<span class="pill ${m[0]}"><i class="ti ${m[1]}"></i>${m[2]}</span>`;
}
function pillBayar(status, tgl){
  if(status!=='Sudah Bayar' || !tgl) return '<span class="small-muted">-</span>';
  return `<span class="pill pill-sudah"><i class="ti ti-circle-check"></i>${fmtDate(tgl)}</span>`;
}
// Surat terakhir per kendaraan (tanggal dibuat + jenisnya); hanya untuk kendaraan yang sedang tampil.
const suratTerakhirMap = {}, bayarTerakhirMap = {};
async function muatSuratTerakhir(ids){
  ids.forEach(id=>{ delete suratTerakhirMap[id]; delete bayarTerakhirMap[id]; });
  if(!ids.length) return;
  const { data: trx } = await sb.from('transaksi_pembayaran').select('kendaraan_id, tgl_bayar').in('kendaraan_id', ids).order('tgl_bayar', {ascending:false});
  (trx||[]).forEach(t=>{ if(!bayarTerakhirMap[t.kendaraan_id]) bayarTerakhirMap[t.kendaraan_id] = t.tgl_bayar; });
  const { data } = await sb.from('surat_spjt').select('kendaraan_id, jenis, tgl_draft, created_at').in('kendaraan_id', ids).order('created_at', {ascending:false});
  (data||[]).forEach(r=>{ if(!suratTerakhirMap[r.kendaraan_id]) suratTerakhirMap[r.kendaraan_id] = { tgl: r.tgl_draft || r.created_at, jenis: r.jenis || 'SPJT' }; });
}
function rowToHtml(r){
  kendaraanCache[r.id] = r;
  const badgeClass = {
    'Sudah Bayar':'badge-sudah','Belum Bayar':'badge-belum','Masih Aktif':'badge-aktif','Luar Daerah':'badge-luar'
  }[r.status_bayar] || 'badge-aktif';
  const statusKendaraanBadge = r.status_kendaraan==='aktif' ? '' :
    `<span class="badge ${r.status_kendaraan==='rusak'?'badge-rusak':(['tidak_ditemukan','dihapus'].includes(r.status_kendaraan)?'badge-tdkada':'badge-lelang')}">${String(r.status_kendaraan).replace('_',' ')}</span>`;
  return `<tr data-id="${r.id}">
    <td>${r.nopol}</td>
    <td>${r.opd?.nama || '-'}</td>
    <td>${r.atas_nama || '-'}</td>
    <td>${fmtDate(r.tgl_akhir_pkb)}</td>
    <td>${pillBayar(r.status_bayar, bayarTerakhirMap[r.id] || r.tgl_bayar_terakhir)}</td>
    <td>${pillStatus(r.status_bayar)}</td>
    ${(()=>{ const st = suratTerakhirMap[r.id]; return st ? `<td>${fmtDate(st.tgl)}</td><td><span class="badge badge-luar">${NAMA_JENIS_SURAT[st.jenis]||st.jenis}</span></td>` : '<td><span class="small-muted">-</span></td><td><span class="small-muted">-</span></td>'; })()}
    ${(()=>{
      const ada = tagihanTampil(r) > 0;
      const c = (n, tebal)=> `<td style="text-align:right;white-space:nowrap">${(ada && Math.round(Number(n||0))>0) ? (tebal?`<b>${fmtRupiah(Math.round(Number(n)))}</b>`:fmtRupiah(Math.round(Number(n)))) : '<span class="small-muted">-</span>'}</td>`;
      const jr = Number(r.spjt_swdkllj||0)+Number(r.spjt_denda_jr||0);
      let tot = c(r.spjt_total, true);
      if(ada && r.pm_id && Number(r.potongan_total||0)>0){
        tot = `<td style="text-align:right;white-space:nowrap"><span class="small-muted" style="text-decoration:line-through">${fmtRupiah(Math.round(Number(r.spjt_total_normal||0)))}</span><br><b>${fmtRupiah(Math.round(Number(r.spjt_total||0)))}</b></td>`;
      }
      return c(r.spjt_pokok)+c(r.spjt_denda_pkb)+c(r.spjt_opsen)+c(r.spjt_denda_opsen)+c(jr)+c(r.spjt_stnk)+c(r.spjt_plat)+tot;
    })()}
    <td>${statusKendaraanBadge || '<span class="small-muted">aktif</span>'}</td>
    <td>
      <button class="btn btn-sm" onclick="openRincianTagihan('${r.id}')">Rincian</button>
      <button class="btn btn-sm btn-amber" onclick="openStatusModal('${r.id}','${r.nopol}','rusak')">Rusak</button>
      <button class="btn btn-sm btn-purple" onclick="openStatusModal('${r.id}','${r.nopol}','lelang')">Lelang</button>
      <button class="btn btn-sm btn-red" onclick="openStatusModal('${r.id}','${r.nopol}','tidak_ditemukan')">Tidak ditemukan</button>
      <button class="btn btn-sm btn-blue" onclick="openMutasiModal('${r.id}','${r.nopol}','${r.opd_id||''}')">Mutasi</button>
    </td>
  </tr>`;
}
document.getElementById('kendaraan-search').addEventListener('input', debounce(()=>loadKendaraan(true), 400));
document.getElementById('ringkasan-search').addEventListener('input', debounce(cariRingkasan, 350));
document.getElementById('kendaraan-filter-status').addEventListener('change', ()=>loadKendaraan(true));
document.getElementById('btn-load-more').addEventListener('click', ()=>loadKendaraan(false));
function debounce(fn, ms){ let t; return (...a)=>{ clearTimeout(t); t=setTimeout(()=>fn(...a), ms); }; }

/* ---- status modal ---- */
function openStatusModal(id, nopol, newStatus){
  activeStatusTarget = { id, nopol, newStatus };
  document.getElementById('status-modal-title').textContent = `Tandai sebagai ${newStatus.replace('_',' ')}`;
  document.getElementById('status-kendaraan-label').textContent = `Kendaraan ${nopol} akan dikeluarkan dari perhitungan kepatuhan serta daftar SPJT / STPD / Pemutakhiran. Perubahan dicatat di riwayat dan log audit.`;
  document.getElementById('status-alasan').value = '';
  document.getElementById('modal-status').classList.remove('hidden');
}
document.getElementById('status-cancel').addEventListener('click', ()=>document.getElementById('modal-status').classList.add('hidden'));
document.getElementById('status-confirm').addEventListener('click', async ()=>{
  if(!activeStatusTarget) return;
  const { id, nopol, newStatus } = activeStatusTarget;
  const alasan = document.getElementById('status-alasan').value.trim();
  const { data: existing } = await sb.from('kendaraan').select('status_kendaraan').eq('id', id).single();
  const statusLama = existing?.status_kendaraan || 'aktif';
  const { error } = await sb.from('kendaraan').update({ status_kendaraan: newStatus }).eq('id', id);
  if(error){ toast('Gagal ubah status: '+error.message, 'error'); return; }
  await sb.from('riwayat_status').insert({ kendaraan_id: id, status_lama: statusLama, status_baru: newStatus, oleh: currentUser?.id, alasan });
  await logAudit('ubah_status', 'kendaraan', id, { dari: statusLama, ke: newStatus });
  toast(`${nopol} ditandai ${newStatus.replace('_',' ')}.`, 'success');
  document.getElementById('modal-status').classList.add('hidden');
  loadKendaraan(true);
});

/* ---- mutasi modal ---- */
function openMutasiModal(id, nopol, currentOpdId){
  activeMutasiKendaraanId = { id, nopol, currentOpdId };
  document.getElementById('mutasi-kendaraan-label').textContent = `Pindahkan kendaraan ${nopol} ke OPD lain.`;
  document.getElementById('mutasi-error').style.display = 'none';
  document.querySelector('input[name=mutasi-mode][value=existing]').checked = true;
  document.getElementById('mutasi-existing-field').classList.remove('hidden');
  document.getElementById('mutasi-new-field').classList.add('hidden');
  document.getElementById('mutasi-opd-new').value = '';
  document.getElementById('modal-mutasi').classList.remove('hidden');
}
document.querySelectorAll('input[name=mutasi-mode]').forEach(r=>{
  r.addEventListener('change', (e)=>{
    const isNew = e.target.value === 'new';
    document.getElementById('mutasi-existing-field').classList.toggle('hidden', isNew);
    document.getElementById('mutasi-new-field').classList.toggle('hidden', !isNew);
  });
});
document.getElementById('mutasi-cancel').addEventListener('click', ()=>document.getElementById('modal-mutasi').classList.add('hidden'));
document.getElementById('mutasi-confirm').addEventListener('click', async ()=>{
  const mode = document.querySelector('input[name=mutasi-mode]:checked').value;
  const errEl = document.getElementById('mutasi-error');
  errEl.style.display = 'none';
  let tujuanOpdId = null, tujuanNama = '';
  if(mode==='existing'){
    tujuanOpdId = document.getElementById('mutasi-opd-select').value;
    if(!tujuanOpdId){ errEl.textContent='Pilih OPD tujuan.'; errEl.style.display='block'; return; }
    tujuanNama = opdList.find(o=>o.id===tujuanOpdId)?.nama || '';
  } else {
    const nama = document.getElementById('mutasi-opd-new').value.trim();
    if(!nama){ errEl.textContent='Isi nama OPD baru.'; errEl.style.display='block'; return; }
    const { data: newOpd, error: insErr } = await sb.from('opd').insert({ nama }).select().single();
    if(insErr){ errEl.textContent='Gagal membuat OPD: '+insErr.message; errEl.style.display='block'; return; }
    tujuanOpdId = newOpd.id; tujuanNama = newOpd.nama;
    opdList.push(newOpd);
  }
  const { id, currentOpdId } = activeMutasiKendaraanId;
  const { error } = await sb.from('kendaraan').update({ opd_id: tujuanOpdId }).eq('id', id);
  if(error){ errEl.textContent='Gagal memindahkan: '+error.message; errEl.style.display='block'; return; }
  await sb.from('riwayat_mutasi').insert({ kendaraan_id: id, opd_asal_id: currentOpdId||null, opd_tujuan_id: tujuanOpdId, oleh: currentUser?.id });
  await logAudit('mutasi', 'kendaraan', id, { ke_opd: tujuanNama });
  toast('Kendaraan berhasil dimutasi ke ' + tujuanNama + '.', 'success');
  document.getElementById('modal-mutasi').classList.add('hidden');
  loadKendaraan(true);
});

/* ---------------- RINGKASAN OPD ---------------- */
async function loadRingkasan(){
  const { data, error } = await sb.from('v_ringkasan_opd').select('*');
  if(error){ document.getElementById('ringkasan-tbody').innerHTML = `<tr><td colspan="6">Gagal memuat: ${error.message}</td></tr>`; return; }
  ringkasanData = data || [];
  renderRingkasan();
}
// Cari OPD: cocok bila nama OPD memuat kata kunci, ATAU ada kendaraan di OPD itu yang nopol /
// nama pemegangnya memuat kata kunci (jadi kita bisa ketik nopol lalu tahu itu milik OPD mana).
let ringkasanCari = { term:'', opdIds:new Set(), hitPerOpd:{} };
async function cariRingkasan(){
  const term = document.getElementById('ringkasan-search').value.trim();
  ringkasanCari = { term, opdIds:new Set(), hitPerOpd:{} };
  if(term.length >= 2){
    const safe = term.replace(/[%,()]/g,' ');
    const { data } = await sb.from('v_status_kendaraan').select('opd_id, nopol')
      .or(`nopol.ilike.%${safe}%,atas_nama.ilike.%${safe}%,pemilik.ilike.%${safe}%`).limit(2000);
    (data||[]).forEach(k=>{ if(!k.opd_id) return; ringkasanCari.opdIds.add(k.opd_id); ringkasanCari.hitPerOpd[k.opd_id] = (ringkasanCari.hitPerOpd[k.opd_id]||0)+1; });
  }
  renderRingkasan();
}
function renderRingkasan(){
  const { col, dir } = ringkasanSort;
  const term = (ringkasanCari.term||'').toLowerCase();
  const base = !term ? ringkasanData : ringkasanData.filter(r=>
    (r.nama_opd||'').toLowerCase().includes(term) || ringkasanCari.opdIds.has(r.opd_id));
  const info = document.getElementById('ringkasan-search-info');
  if(info) info.textContent = term ? `${base.length} dari ${ringkasanData.length} OPD cocok dengan “${ringkasanCari.term}”.` : '';
  const sorted = [...base].sort((a,b)=>{
    let av=a[col], bv=b[col];
    if(typeof av==='string') return dir==='asc' ? av.localeCompare(bv) : bv.localeCompare(av);
    return dir==='asc' ? av-bv : bv-av;
  });
  document.getElementById('ringkasan-tbody').innerHTML = sorted.map(r=>`
    <tr style="cursor:pointer" onclick="openOpdDetail('${r.opd_id}',${qa(r.nama_opd)})">
      <td>${r.nama_opd}${ringkasanCari.hitPerOpd[r.opd_id] ? ` <span class="badge badge-aktif">${ringkasanCari.hitPerOpd[r.opd_id]} kendaraan cocok</span>` : ''}</td>
      <td>${r.jumlah_kendaraan}</td>
      <td>${r.jumlah_sudah_bayar}</td>
      <td>${r.jumlah_belum_bayar}</td>
      <td>${fmtRupiah(r.total_tunggakan)}</td>
      <td>${r.persentase_kepatuhan}%</td>
    </tr>`).join('') || '<tr><td colspan="6" class="small-muted" style="padding:16px">Belum ada data.</td></tr>';
}

/* ---------------- PROFILING PENAGIHAN ---------------- */
let profilingSortCol = 'jumlah_kendaraan';
async function loadProfiling(){
  if(!ringkasanData || !ringkasanData.length){
    const { data } = await sb.from('v_ringkasan_opd').select('*');
    ringkasanData = data || [];
  }
  renderProfiling();
}
function renderProfiling(){
  const sorted = [...ringkasanData].sort((a,b)=> Number(b[profilingSortCol]||0) - Number(a[profilingSortCol]||0));
  document.getElementById('profiling-tbody').innerHTML = sorted.map((r,i)=>`
    <tr style="cursor:pointer" onclick="openOpdDetail('${r.opd_id}',${qa(r.nama_opd)})">
      <td>${i+1}</td>
      <td>${r.nama_opd}</td>
      <td>${r.jumlah_kendaraan}</td>
      <td>${r.jumlah_belum_bayar}</td>
      <td>${fmtRupiah(r.total_tunggakan)}</td>
      <td>${r.persentase_kepatuhan}%</td>
    </tr>`).join('') || '<tr><td colspan="6" class="small-muted" style="padding:16px">Belum ada data.</td></tr>';
}
document.getElementById('btn-profil-kendaraan').addEventListener('click', (e)=>{
  profilingSortCol = 'jumlah_kendaraan';
  e.target.classList.add('btn-red'); e.target.classList.remove('btn');
  document.getElementById('btn-profil-tunggakan').classList.add('btn'); document.getElementById('btn-profil-tunggakan').classList.remove('btn-red');
  renderProfiling();
});
document.getElementById('btn-profil-tunggakan').addEventListener('click', (e)=>{
  profilingSortCol = 'total_tunggakan';
  e.target.classList.add('btn-red'); e.target.classList.remove('btn');
  document.getElementById('btn-profil-kendaraan').classList.add('btn'); document.getElementById('btn-profil-kendaraan').classList.remove('btn-red');
  renderProfiling();
});

/* ---------------- DETAIL OPD ---------------- */
let currentOpdDetail = null;
async function openOpdDetail(opdId, opdName){
  currentOpdDetail = { id: opdId, nama: opdName };
  document.querySelectorAll('.page').forEach(p=>p.classList.add('hidden'));
  document.getElementById('page-opd-detail').classList.remove('hidden');
  document.getElementById('opd-detail-title').textContent = opdName;
  document.getElementById('opd-detail-tbody').innerHTML = '<tr><td colspan="9" class="small-muted" style="padding:16px">Memuat…</td></tr>';

  const kendaraan = await fetchAllRows(()=> sb.from('v_status_kendaraan').select('*').eq('opd_id', opdId));
  const total = kendaraan.length;
  const sudah = kendaraan.filter(k=>k.status_bayar==='Sudah Bayar').length;
  const belum = kendaraan.filter(k=>k.status_bayar==='Belum Bayar').length;
  const patuh = total ? Math.round(100*sudah/total) : 0;
  const kpiVals = document.querySelectorAll('#opd-detail-kpi .value');
  kpiVals[0].textContent = total; kpiVals[1].textContent = sudah; kpiVals[2].textContent = belum; kpiVals[3].textContent = patuh+'%';

  const ids = kendaraan.map(k=>k.id);
  let suratMap = {}, transaksiMap = {};
  if(ids.length){
    const { data: suratRows } = await sb.from('surat_spjt').select('kendaraan_id, jenis, tgl_draft, created_at').in('kendaraan_id', ids).order('created_at', {ascending:false});
    (suratRows||[]).forEach(s=>{ if(!suratMap[s.kendaraan_id]) suratMap[s.kendaraan_id] = { tgl: s.tgl_draft || s.created_at, jenis: s.jenis || 'SPJT' }; });
    const { data: transRows } = await sb.from('transaksi_pembayaran').select('kendaraan_id, tgl_bayar').in('kendaraan_id', ids).order('tgl_bayar', {ascending:false});
    (transRows||[]).forEach(t=>{ if(!transaksiMap[t.kendaraan_id]) transaksiMap[t.kendaraan_id] = t.tgl_bayar; });
  }

  opdDetailData = { kendaraan, suratMap, transaksiMap };
  document.getElementById('opd-detail-filter-status').value = '';
  renderOpdDetail();
  muatRiwayatOpd(opdId, ids);
}
async function muatRiwayatOpd(opdId, ids){
  const tb = document.getElementById('opd-riwayat-tbody');
  const baris = [];
  const { data: rk, error: e1 } = await sb.from('riwayat_kendaraan').select('tanggal, nopol, jenis, keterangan').eq('opd_id', opdId).order('tanggal',{ascending:false}).limit(200);
  if(e1) tb.innerHTML = `<tr><td colspan="4" class="small-muted" style="padding:16px">Riwayat belum bisa dimuat: ${e1.message} (jalankan sapa_dinas_riwayat_kendaraan.sql)</td></tr>`;
  (rk||[]).forEach(r=> baris.push({ t:r.tanggal, nopol:r.nopol, jenis: NAMA_JENIS_RIWAYAT[r.jenis] || r.jenis, ket:r.keterangan }));
  // Kendaraan yang sudah rusak/lelang tidak ada lagi di v_status_kendaraan (hanya yang aktif), jadi ambil semua kendaraan OPD langsung dari tabel.
  const semua = await fetchAllRows(()=> sb.from('kendaraan').select('id, nopol').eq('opd_id', opdId));
  const nm = new Map(semua.map(k=>[k.id,k.nopol]));
  const idsSemua = [...nm.keys()];
  for(let i=0;i<idsSemua.length;i+=150){
    const part = idsSemua.slice(i,i+150);
    const { data: st } = await sb.from('riwayat_status').select('kendaraan_id, tanggal, status_lama, status_baru, alasan').in('kendaraan_id', part);
    (st||[]).forEach(r=> baris.push({ t:r.tanggal, nopol:nm.get(r.kendaraan_id)||'-', jenis:'Status kendaraan', ket:`${r.status_lama||'-'} → ${r.status_baru||'-'}${r.alasan?' ('+r.alasan+')':''}` }));
  }
  // Mutasi: tampil di OPD asal maupun OPD tujuan
  const { data: ms } = await sb.from('riwayat_mutasi').select('kendaraan_id, tanggal, opd_asal_id, opd_tujuan_id, kendaraan(nopol), asal:opd_asal_id(nama), tujuan:opd_tujuan_id(nama)').or(`opd_asal_id.eq.${opdId},opd_tujuan_id.eq.${opdId}`).order('tanggal',{ascending:false}).limit(200);
  (ms||[]).forEach(r=> baris.push({ t:r.tanggal, nopol:r.kendaraan?.nopol||nm.get(r.kendaraan_id)||'-', jenis:'Mutasi OPD', ket:`${r.asal?.nama||'-'} → ${r.tujuan?.nama||'-'}` }));
  baris.sort((a,b)=> String(b.t).localeCompare(String(a.t)));
  if(!e1) tb.innerHTML = baris.slice(0,200).map(r=>`<tr><td>${fmtDate(r.t)}</td><td>${r.nopol||'-'}</td><td><span class="badge badge-luar">${r.jenis}</span></td><td>${r.ket||'-'}</td></tr>`).join('') || '<tr><td colspan="4" class="small-muted" style="padding:16px">Belum ada riwayat perubahan.</td></tr>';
}
let opdDetailData = null;
function renderOpdDetail(){
  if(!opdDetailData) return;
  const { kendaraan, suratMap, transaksiMap } = opdDetailData;
  const f = document.getElementById('opd-detail-filter-status').value;
  const daftar = f ? kendaraan.filter(k=>k.status_bayar===f) : kendaraan;
  document.getElementById('opd-detail-tbody').innerHTML = daftar.map(k=>`
    <tr>
      <td>${k.nopol}</td>
      <td>${k.atas_nama||'-'}</td>
      <td>${k.kode_jenis||k.jenis_kendaraan||'-'}</td>
      <td>${k.merek||'-'}</td>
      <td>${k.model||'-'}</td>
      <td>${k.tahun_rakitan||'-'}</td>
      <td>${fmtDate(k.tgl_akhir_pkb)}</td>
      <td>${pillBayar(k.status_bayar, transaksiMap[k.id] || k.tgl_bayar_terakhir)}</td>
      <td>${pillStatus(k.status_bayar)}</td>
      <td>${suratMap[k.id] ? fmtDate(suratMap[k.id].tgl)+' <span class="badge badge-luar">'+(NAMA_JENIS_SURAT[suratMap[k.id].jenis]||suratMap[k.id].jenis)+'</span>' : '-'}</td>
    </tr>`).join('') || '<tr><td colspan="9" class="small-muted" style="padding:16px">Tidak ada kendaraan.</td></tr>';
}
async function ubahNamaOpd(){
  if(!currentOpdDetail) return;
  const lama = currentOpdDetail.nama;
  const input = prompt('Nama OPD baru:', lama);
  if(input === null) return;
  const baru = input.trim().replace(/\s+/g,' ');
  if(!baru || baru === lama) return;
  const { error } = await sb.from('opd').update({ nama: baru }).eq('id', currentOpdDetail.id);
  if(error){ toast(/duplicate|unique/i.test(error.message) ? `Nama "${baru}" sudah dipakai OPD lain.` : 'Gagal mengubah nama: '+error.message, 'error'); return; }
  await logAudit('ubah_nama_opd', 'opd', currentOpdDetail.id, { dari: lama, ke: baru });
  currentOpdDetail.nama = baru;
  document.getElementById('opd-detail-title').textContent = baru;
  toast(`Nama OPD diubah menjadi "${baru}".`, 'success');
  loadOpdList();
  if(typeof loadRingkasan==='function') loadRingkasan();
}
function closeOpdDetail(){
  document.getElementById('page-opd-detail').classList.add('hidden');
  document.getElementById('page-ringkasan').classList.remove('hidden');
}
document.querySelectorAll('#page-ringkasan th[data-sort]').forEach(th=>{
  th.addEventListener('click', ()=>{
    const col = th.dataset.sort;
    ringkasanSort.dir = (ringkasanSort.col===col && ringkasanSort.dir==='desc') ? 'asc' : 'desc';
    ringkasanSort.col = col;
    renderRingkasan();
  });
});
