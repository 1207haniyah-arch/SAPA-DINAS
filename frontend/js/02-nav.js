/* ---------------- NAV ---------------- */
document.querySelectorAll('.nav-item[data-page]').forEach(btn=>{
  btn.addEventListener('click', ()=>{
    document.querySelectorAll('.nav-item[data-page]').forEach(b=>b.classList.remove('active'));
    btn.classList.add('active');
    document.querySelectorAll('.page').forEach(p=>p.classList.add('hidden'));
    const page = btn.dataset.page;
    document.getElementById('page-'+page).classList.remove('hidden');
    if(page==='dashboard') loadDashboard();
    if(page==='kendaraan') loadKendaraan(true);
    if(page==='ringkasan') loadRingkasan();
    if(page==='profiling') loadProfiling();
    if(page==='statistik') loadStatistik();
    if(page==='surat') loadSurat();
    if(page==='riwayat') muatRiwayatSurat();
    if(page==='import'){}
    if(page==='export'){}
    if(page==='log') loadLog();
    if(page==='pengaturan') loadPengaturan();
  });
});

/* ---------------- OPD LIST ---------------- */
async function loadOpdList(){
  const { data, error } = await sb.from('opd').select('id, nama').order('nama');
  if(!error) opdList = data || [];
  const sel = document.getElementById('mutasi-opd-select');
  sel.innerHTML = opdList.map(o=>`<option value="${o.id}">${o.nama}</option>`).join('');
}

/* ---------------- DASHBOARD ---------------- */
async function loadDashboard(){
  const now = new Date();
  const year = now.getFullYear(), month = now.getMonth();
  const monthStart = new Date(year, month, 1).toISOString().slice(0,10);
  const monthEnd = new Date(year, month+1, 0).toISOString().slice(0,10);
  const in60 = new Date(); in60.setDate(now.getDate()+60);
  const in60str = in60.toISOString().slice(0,10);

  const hasil = await Promise.all([
    sb.from('v_status_ringan').select('id', {count:'exact', head:true}),
    sb.from('v_status_ringan').select('id', {count:'exact', head:true}).eq('status_bayar','Sudah Bayar'),
    sb.from('v_status_ringan').select('id', {count:'exact', head:true}).eq('status_bayar','Belum Bayar'),
    sb.from('v_status_ringan').select('id', {count:'exact', head:true}).eq('status_bayar','Masih Aktif').lte('tgl_akhir_pkb', in60str)
  ]);
  const [{count: total}, {count: sudah}, {count: belum}, {count: mendekati}] = hasil;
  const errHasil = hasil.find(h=>h.error);
  if(errHasil) toast('Dashboard gagal memuat sebagian data: '+errHasil.error.message, 'error');

  const kpiCards = document.querySelectorAll('#kpi-grid .kpi-card .value');
  kpiCards[0].textContent = total ?? 0;
  kpiCards[1].textContent = sudah ?? 0;
  kpiCards[2].textContent = mendekati ?? 0;
  kpiCards[3].textContent = belum ?? 0;

  // Hal-hal yang tidak saling bergantung dimuat bersamaan, dan memakai view ringan (tanpa mesin tagihan penuh).
  const pSurat = sb.from('surat_spjt').select('status_workflow').eq('jenis','SPJT');
  const pReal = sb.from('v_realisasi_bulanan').select('*').like('periode', String(new Date().getFullYear())+'%');
  const pKal = renderCalendar(monthStart, monthEnd);
  const { data: ringkasan } = await sb.from('v_ringkasan_opd').select('*');
  if(ringkasan && ringkasan.length){
    const byKendaraan = [...ringkasan].sort((a,b)=>b.jumlah_kendaraan-a.jumlah_kendaraan)[0];
    const byTunggakan = [...ringkasan].sort((a,b)=>b.total_tunggakan-a.total_tunggakan)[0];
    const byKepatuhan = [...ringkasan].sort((a,b)=>b.persentase_kepatuhan-a.persentase_kepatuhan)[0];
    const cards = document.querySelectorAll('#profil-grid .profil-card');
    cards[0].querySelector('.opd-name').textContent = byKendaraan.nama_opd;
    cards[0].querySelector('.metric').textContent = byKendaraan.jumlah_kendaraan + ' kendaraan';
    cards[1].querySelector('.opd-name').textContent = byTunggakan.nama_opd;
    cards[1].querySelector('.metric').textContent = fmtRupiah(byTunggakan.total_tunggakan);
    cards[2].querySelector('.opd-name').textContent = byKepatuhan.nama_opd;
    cards[2].querySelector('.metric').textContent = byKepatuhan.persentase_kepatuhan + '% patuh';

    const flagged = ringkasan.filter(r=>r.persentase_kepatuhan < 50 && r.jumlah_kendaraan > 0)
      .sort((a,b)=>a.persentase_kepatuhan-b.persentase_kepatuhan).slice(0,5);
    const flagList = document.getElementById('flag-list');
    flagList.innerHTML = flagged.length ? flagged.map(f=>
      `<div style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--border)">
        <span>${f.nama_opd}</span><span class="badge badge-belum">${f.persentase_kepatuhan}%</span>
      </div>`).join('') : 'Tidak ada OPD dengan kepatuhan di bawah 50%.';
  }

  const { data: suratRows } = await pSurat;
  if(suratRows){
    const counts = {draft:0, dicetak:0, diserahkan:0, ditindaklanjuti:0};
    suratRows.forEach(s=>{ if(counts[s.status_workflow]!==undefined) counts[s.status_workflow]++; });
    const cards = document.querySelectorAll('#surat-status-row .value');
    cards[0].textContent = counts.draft;
    cards[1].textContent = counts.dicetak;
    cards[2].textContent = counts.diserahkan;
    cards[3].textContent = counts.ditindaklanjuti;
  }

  // Realisasi dibaca dari data transaksi pembayaran (v_realisasi_bulanan), tahun berjalan.
  const currentYear = String(now.getFullYear());
  const { data: bulananTahunIni } = await pReal;
  const totalPokokTahunIni = (bulananTahunIni||[]).reduce((s,r)=>s+Number(r.total_pkb_pokok||0),0);
  const totalOpsenTahunIni = (bulananTahunIni||[]).reduce((s,r)=>s+Number(r.total_opsen||0),0);
  document.getElementById('realisasi-pokok-tahun-ini').textContent = fmtRupiah(totalPokokTahunIni);
  document.getElementById('realisasi-opsen-tahun-ini').textContent = fmtRupiah(totalOpsenTahunIni);

  // Potensi tunggakan: dihitung live di database (pokok per tahun x tahun lewat, maks 5 tahun;
  // opsen 66% untuk tahun pajak jatuh tempo >= 5 Jan 2025; masa pajak baru ikut bertambah H-60).
  const rk = ringkasan || [];
  const sumF = (arr,k)=> arr.reduce((a,r)=>a+Number(r[k]||0),0);
  const tgJumlah = sumF(rk,'jumlah_belum_bayar');
  document.getElementById('potensi-tunggakan-total').textContent = fmtRupiah(sumF(rk,'total_tunggakan'));
  document.getElementById('potensi-tunggakan-sub').textContent = `${tgJumlah} kendaraan menunggak · denda PKB ${fmtRupiah(sumF(rk,'total_denda_pkb'))} (di luar pokok)`;
  await pKal;
}

let calendarDayData = {};
async function renderCalendar(monthStart, monthEnd){
  const { data: statusRows } = await sb.from('kendaraan').select('nopol, atas_nama, tgl_akhir_pkb, opd(nama)').eq('status_kendaraan','aktif')
    .gte('tgl_akhir_pkb', monthStart).lte('tgl_akhir_pkb', monthEnd);
  const now = new Date();
  const year = now.getFullYear(), month = now.getMonth();
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month+1, 0).getDate();
  calendarDayData = {};
  (statusRows||[]).forEach(r=>{
    if(!r.tgl_akhir_pkb) return;
    const d = new Date(r.tgl_akhir_pkb);
    const day = d.getDate();
    if(!calendarDayData[day]) calendarDayData[day] = [];
    calendarDayData[day].push({ nopol:r.nopol, atas_nama:r.atas_nama, opd:r.opd?.nama||'-', isPast: d < now });
  });
  let html = ['M','S','S','R','K','J','S'].map(d=>`<div class="cal-dow">${d}</div>`).join('');
  for(let i=0;i<firstDay;i++) html += '<div class="cal-day empty"></div>';
  for(let d=1; d<=daysInMonth; d++){
    const items = calendarDayData[d];
    let cls = '', badge = '', onclick = '';
    if(items && items.length){
      cls = items.some(it=>it.isPast) ? ' due-red' : ' due-yellow';
      badge = `<span class="cal-count">${items.length}</span>`;
      onclick = ` onclick="openKalenderDetail(${d})" style="cursor:pointer"`;
    }
    html += `<div class="cal-day${cls}"${onclick}>${d}${badge}</div>`;
  }
  document.getElementById('cal-grid').innerHTML = html;
}
function openKalenderDetail(day){
  const items = calendarDayData[day] || [];
  document.getElementById('kalender-detail-title').textContent = `Jatuh tempo tanggal ${day}`;
  document.getElementById('kalender-detail-body').innerHTML = items.map(it=>`
    <tr>
      <td>${it.nopol}</td>
      <td>${it.opd}</td>
      <td>${it.atas_nama||'-'}</td>
      <td>${it.isPast ? '<span class="badge badge-belum">Lewat jatuh tempo</span>' : '<span class="badge badge-aktif">Mendekati</span>'}</td>
    </tr>`).join('') || '<tr><td colspan="4" class="small-muted" style="padding:16px">Tidak ada kendaraan.</td></tr>';
  document.getElementById('modal-kalender-detail').classList.remove('hidden');
}
document.getElementById('kalender-detail-close').addEventListener('click', ()=>document.getElementById('modal-kalender-detail').classList.add('hidden'));

/* ---- konfirmasi keputusan untuk nopol baru plat merah (KT, kode plat 3) ---- */
// Hasil per nopol: '__skip__' (lewati), '__hold__' (hold, putuskan nanti), atau id OPD (langsung dibuatkan).
function askDecisionForNewNopols(nopolList){
  return new Promise((resolve)=>{
    const modal = document.getElementById('modal-konfirmasi-opd-baru');
    const tbody = document.getElementById('konfirmasi-opd-tbody');
    const opsiOpd = ['<option value="__hold__" selected>Hold (putuskan nanti)</option>', '<option value="__skip__">Lewati</option>']
      .concat(opdList.map(o=>`<option value="${o.id}">${o.nama}</option>`)).join('');
    tbody.innerHTML = nopolList.map(n=>`
      <tr>
        <td>${n}</td>
        <td><select data-nopol="${n.toString().replace(/"/g,'&quot;')}" class="konfirmasi-opd-select" style="width:100%;padding:6px;border-radius:6px;border:1px solid var(--border)">${opsiOpd}</select></td>
      </tr>`).join('');
    const selAll = document.getElementById('konfirmasi-opd-semua');
    selAll.innerHTML = '<option value="">— pilih untuk isi semua baris —</option><option value="__skip__">Lewati semua</option><option value="__hold__">Hold semua</option>' + opdList.map(o=>`<option value="${o.id}">${o.nama}</option>`).join('');
    selAll.value = '';
    selAll.onchange = ()=>{
      if(selAll.value) tbody.querySelectorAll('.konfirmasi-opd-select').forEach(sel=> sel.value = selAll.value);
    };
    const btnLanjut = document.getElementById('konfirmasi-opd-lanjut');
    const btnBatal = document.getElementById('konfirmasi-opd-batal');
    const cleanup = ()=>{ modal.classList.add('hidden'); btnLanjut.onclick=null; btnBatal.onclick=null; };
    btnLanjut.onclick = ()=>{
      const map = {};
      tbody.querySelectorAll('.konfirmasi-opd-select').forEach(sel=>{ map[sel.dataset.nopol] = sel.value; });
      cleanup();
      resolve(map);
    };
    btnBatal.onclick = ()=>{ cleanup(); resolve(null); };
    modal.classList.remove('hidden');
  });
}
