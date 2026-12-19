/* =====================================================================
   SAPA DINAS — MODE DEMO
   Pengganti supabase-js yang berjalan sepenuhnya di browser.
   Meniru API query builder Supabase (select/eq/in/order/range/insert/...)
   di atas tabel dalam memori yang diisi DATA FIKTIF dan disimpan di
   localStorage, sehingga seluruh menu bisa dicoba tanpa server.
   View dan RPC (v_status_kendaraan, v_ringkasan_opd, rincian_tagihan, ...)
   dihitung ulang dari tabel dasar setiap kali diminta.
   ===================================================================== */
(function () {
  'use strict';
  const LS_KEY = 'sapa_dinas_demo_db_v1';
  const DAY = 864e5;
  const today = () => { const t = new Date(); t.setHours(0, 0, 0, 0); return t; };
  const iso = d => { const x = new Date(d); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
  const addDays = (d, n) => new Date(new Date(d).getTime() + n * DAY);
  const parseD = s => (s ? new Date(String(s).slice(0, 10) + 'T00:00:00') : null);
  let seq = 1;
  const uid = () => 'demo-' + Date.now().toString(36) + '-' + (seq++).toString(36);

  /* ---------------- data dummy ---------------- */
  function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
  function seed() {
    const R = rng(20261219), pick = a => a[Math.floor(R() * a.length)], ri = (a, b) => a + Math.floor(R() * (b - a + 1));
    const OPD = ['Dinas Contoh Pendidikan', 'Dinas Contoh Kesehatan', 'Badan Contoh Perencanaan Daerah', 'Dinas Contoh Pekerjaan Umum',
      'Dinas Contoh Perhubungan', 'Dinas Contoh Lingkungan Hidup', 'Dinas Contoh Sosial', 'Badan Contoh Kepegawaian',
      'Dinas Contoh Pariwisata', 'Satuan Contoh Polisi Pamong Praja', 'Kecamatan Contoh Utara', 'Kecamatan Contoh Seberang'];
    const FN = ['Andi', 'Budi', 'Citra', 'Dewi', 'Eko', 'Fitri', 'Gilang', 'Hendra', 'Indah', 'Joko', 'Kurnia', 'Lina', 'Rizal', 'Sari', 'Taufik', 'Wulan'];
    const LN = ['Pratama', 'Saputra', 'Wijaya', 'Lestari', 'Hidayat', 'Kusuma', 'Santoso', 'Permana', 'Nugroho', 'Rahman', 'Utami', 'Halim'];
    const MK = [['HONDA', 'BEAT', 'SEPEDA MOTOR', 250000], ['YAMAHA', 'NMAX', 'SEPEDA MOTOR', 420000], ['TOYOTA', 'AVANZA 1.5 G', 'MINIBUS', 2350000],
      ['MITSUBISHI', 'PAJERO SPORT', 'JEEP', 5600000], ['TOYOTA', 'HILUX 2.4 DC', 'PICK UP', 3100000], ['ISUZU', 'ELF NMR', 'MICROBUS', 2700000],
      ['TOYOTA', 'INNOVA 2.0 G', 'MINIBUS', 3300000], ['SUZUKI', 'ERTIGA GL', 'MINIBUS', 1900000]];
    const db = { opd: [], kendaraan: [], transaksi_pembayaran: [], surat_spjt: [], riwayat_kendaraan: [], riwayat_status: [], riwayat_mutasi: [],
      kendaraan_hold: [], pemutihan_program: [], pemutihan_diskon_pokok: [], audit_log: [], pengaturan_surat: [], pengaturan_app: [], njkb_ref: [],
      ref_parameter_pajak: [
        { kunci: 'opsen_persen', nilai: 66, tanggal: '2025-01-05', uraian: 'Opsen PKB (persen dari pokok)' },
        { kunci: 'denda_pkb_persen_bulan', nilai: 1, tanggal: null, uraian: 'Denda PKB per bulan (persen)' },
        { kunci: 'denda_pkb_maks_bulan', nilai: 24, tanggal: null, uraian: 'Batas bulan denda PKB' }],
      ref_golongan_jr: [{ kode: 'II', uraian: 'Sepeda motor > 50 cc', tarif: 35000 }, { kode: 'V', uraian: 'Mobil penumpang / pick up', tarif: 143000 }],
      ref_jr_jenis_dasar: [{ kode_jenis: 'SEPEDA MOTOR', jenis_dasar: 'II' }, { kode_jenis: 'MINIBUS', jenis_dasar: 'V' }, { kode_jenis: 'JEEP', jenis_dasar: 'V' },
        { kode_jenis: 'PICK UP', jenis_dasar: 'V' }, { kode_jenis: 'MICROBUS', jenis_dasar: 'V' }] };
    OPD.forEach((n, i) => db.opd.push({ id: 'opd-' + (i + 1), nama: n, alamat: 'Jl. Contoh No. ' + (i + 3) + ', Samarinda', created_at: '2026-01-02T00:00:00Z' }));
    const used = new Set(); const t0 = today();
    for (let i = 0; i < 260; i++) {
      let nop; do { nop = 'KT ' + ri(1000, 9999) + ' ' + pick('ABCDEFGHJKLMNPRSTUWYZ') + pick('ABCDEFGHJKLMNPRSTUWYZ'); } while (used.has(nop)); used.add(nop);
      const m = MK[R() < 0.45 ? ri(0, 1) : ri(2, 7)];
      const opd = db.opd[Math.min(OPD.length - 1, Math.floor(Math.pow(R(), 1.6) * OPD.length))];
      const u = R(); const off = u < 0.55 ? ri(61, 360) : u < 0.7 ? ri(1, 60) : ri(-1100, -1); const jt = addDays(t0, off);
      const st = R() < 0.05 ? pick(['rusak', 'lelang', 'tidak_ditemukan']) : 'aktif';
      const nama = pick(FN) + ' ' + pick(LN);
      const id = 'k-' + (i + 1);
      db.kendaraan.push({ id, nopol: nop, nopol_cleaned: nop.replace(/\s/g, ''), nopol_lama: null, opd_id: opd.id, atas_nama: nama, pemilik: opd.nama.toUpperCase(),
        alamat: opd.alamat, merk: m[0], tipe: m[1], jenis_kendaraan: m[2], tahun: ri(2010, 2025), warna: pick(['HITAM', 'PUTIH', 'ABU-ABU', 'MERAH']),
        no_rangka: 'MHDEMO' + String(100000 + i), no_mesin: 'ENDEMO' + String(100000 + i), tgl_akhir_pkb: iso(jt), bea_pkb_pok: m[3], jumlah_pkb: m[3],
        status_kendaraan: st, luar_daerah: R() < 0.02, created_at: '2026-01-02T00:00:00Z' });
      // riwayat pembayaran: beberapa tahun terakhir
      if (off > 0) for (let y = 1; y <= ri(1, 3); y++) {
        const tb = addDays(jt, -365 * y - ri(0, 25));
        if (tb < t0) db.transaksi_pembayaran.push({ id: uid(), kendaraan_id: id, tgl_bayar: iso(tb), periode: iso(tb).slice(0, 7), sumber: 'Demo', pkb_pokok: m[3], pkb_opsen_pok: Math.round(m[3] * 0.66), created_at: iso(tb) + 'T08:00:00Z' });
      }
    }
    // beberapa surat SPJT yang sudah dibuat / diserahkan
    const kandidat = db.kendaraan.filter(k => parseD(k.tgl_akhir_pkb) < addDays(t0, 60)).slice(0, 40);
    kandidat.forEach((k, i) => {
      const tgl = iso(addDays(t0, -ri(5, 120)));
      const wf = ['draft', 'dicetak', 'diserahkan', 'ditindaklanjuti'][i % 4];
      db.surat_spjt.push({ id: uid(), kendaraan_id: k.id, opd_id: k.opd_id, jenis: i % 5 === 0 ? 'PEMUTAKHIRAN' : 'SPJT', nomor_surat: '973/' + (100 + Math.floor(i / 3)) + '/DEMO/' + new Date().getFullYear(),
        status_workflow: wf, tgl_draft: tgl, tgl_serah: wf === 'diserahkan' || wf === 'ditindaklanjuti' ? tgl : null, created_at: tgl + 'T09:00:00Z' });
      if (wf === 'ditindaklanjuti') db.transaksi_pembayaran.push({ id: uid(), kendaraan_id: k.id, tgl_bayar: iso(addDays(parseD(tgl), ri(3, 25))), periode: '', sumber: 'Demo', pkb_pokok: k.bea_pkb_pok, pkb_opsen_pok: Math.round(k.bea_pkb_pok * 0.66) });
    });
    db.transaksi_pembayaran.forEach(t => { t.periode = t.tgl_bayar.slice(0, 7); });
    return db;
  }
  let DB;
  try { DB = JSON.parse(localStorage.getItem(LS_KEY) || 'null'); } catch (e) { DB = null; }
  if (!DB || !DB.kendaraan) DB = seed();
  const save = () => { try { localStorage.setItem(LS_KEY, JSON.stringify(DB)); } catch (e) { } };
  save();
  window.SAPA_DEMO_RESET = () => { localStorage.removeItem(LS_KEY); location.reload(); };

  /* ---------------- mesin tagihan (perkiraan untuk demo) ---------------- */
  const OPSEN = 0.66, JR = 143000, JR_MOTOR = 35000, KARTU = 20000;
  function bayarSetelah(kid, dari) { return DB.transaksi_pembayaran.some(t => t.kendaraan_id === kid && parseD(t.tgl_bayar) >= dari); }
  function tahunan(k) {
    const t0 = today(), jt = parseD(k.tgl_akhir_pkb), out = [];
    if (!jt) return out;
    const motor = /MOTOR/.test(k.jenis_kendaraan || ''), jr = motor ? JR_MOTOR : JR, pokok = Number(k.bea_pkb_pok || 0);
    // tahun-tahun yang sudah jatuh tempo (maks 5) + masa pajak baru yang terbuka H-60
    for (let y = 0; y < 6; y++) {
      const due = addDays(jt, 365 * y);
      if (due > addDays(t0, 60)) break;
      const telat = Math.max(0, Math.round((t0 - due) / DAY)), bln = Math.min(24, Math.ceil(telat / 30));
      out.push({ jatuh_tempo: iso(due), hari_telat: telat, dlm_pkb: y < 5, dlm_jr: y < 5, pokok_pkb: pokok, denda_pkb: Math.round(pokok * 0.01 * bln),
        opsen: Math.round(pokok * OPSEN), denda_opsen: Math.round(pokok * OPSEN * 0.01 * bln), swdkllj: jr, kartu_dana: KARTU, denda_jr: telat > 0 ? Math.round(jr * 0.25) : 0 });
    }
    return out;
  }
  function statusRow(k) {
    const t0 = today(), jt = parseD(k.tgl_akhir_pkb);
    const trx = DB.transaksi_pembayaran.filter(t => t.kendaraan_id === k.id).sort((a, b) => b.tgl_bayar.localeCompare(a.tgl_bayar));
    let status = 'Masih Aktif';
    if (k.luar_daerah) status = 'Luar Daerah';
    else if (jt && jt < t0) status = 'Belum Bayar';
    else if (jt && trx[0] && parseD(trx[0].tgl_bayar) > addDays(jt, -365 - 45)) status = 'Sudah Bayar';
    const masaBaru = status !== 'Belum Bayar' && status !== 'Luar Daerah' && jt && jt <= addDays(t0, 60) && status !== 'Sudah Bayar';
    const rows = (status === 'Belum Bayar' || masaBaru) ? tahunan(k) : [];
    const s = key => rows.reduce((a, x) => a + x[key], 0);
    const o = Object.assign({}, k, {
      status_bayar: status, tgl_bayar_terakhir: trx[0] ? trx[0].tgl_bayar : null, masa_baru_terbuka: !!masaBaru,
      jumlah_tahun_tunggakan: rows.filter(r => r.hari_telat > 0).length, pokok_thn: Number(k.bea_pkb_pok || 0), njkb: null, bobot_njkb: null,
      jr_golongan: /MOTOR/.test(k.jenis_kendaraan || '') ? 'II' : 'V', jr_golongan_uraian: /MOTOR/.test(k.jenis_kendaraan || '') ? 'Sepeda motor' : 'Mobil penumpang / pick up',
      spjt_pokok: s('pokok_pkb'), spjt_denda_pkb: s('denda_pkb'), spjt_opsen: s('opsen'), spjt_denda_opsen: s('denda_opsen'),
      spjt_swdkllj: s('swdkllj') + s('kartu_dana'), spjt_denda_jr: s('denda_jr'), spjt_stnk: 0, spjt_plat: 0, pm_id: null, potongan_total: 0
    });
    o.spjt_total = o.spjt_pokok + o.spjt_denda_pkb + o.spjt_opsen + o.spjt_denda_opsen + o.spjt_swdkllj + o.spjt_denda_jr;
    o.spjt_total_normal = o.spjt_total; o.pemilik = k.pemilik;
    return o;
  }
  const VIEWS = {
    v_status_kendaraan: () => DB.kendaraan.map(statusRow),
    v_status_ringan: () => DB.kendaraan.map(statusRow).map(r => ({ id: r.id, opd_id: r.opd_id, tgl_akhir_pkb: r.tgl_akhir_pkb, status_bayar: r.status_bayar, status_kendaraan: r.status_kendaraan })),
    v_ringkasan_opd: () => DB.opd.map(o => {
      const ks = DB.kendaraan.filter(k => k.opd_id === o.id).map(statusRow);
      const sudah = ks.filter(k => k.status_bayar === 'Sudah Bayar').length, belum = ks.filter(k => k.status_bayar === 'Belum Bayar');
      return { opd_id: o.id, nama_opd: o.nama, jumlah_kendaraan: ks.length, jumlah_sudah_bayar: sudah, jumlah_belum_bayar: belum.length,
        total_tunggakan: belum.reduce((a, k) => a + k.spjt_total, 0), total_denda_pkb: belum.reduce((a, k) => a + k.spjt_denda_pkb, 0),
        persentase_kepatuhan: ks.length ? Math.round(100 * (ks.length - belum.length) / ks.length) : 0 };
    }),
    v_realisasi_bulanan: () => {
      const m = {};
      DB.transaksi_pembayaran.forEach(t => { const p = (t.tgl_bayar || '').slice(0, 7); if (!p) return; m[p] = m[p] || { periode: p, total_pkb_pokok: 0, total_opsen: 0, total_realisasi: 0, jumlah_transaksi: 0 };
        m[p].total_pkb_pokok += Number(t.pkb_pokok || 0); m[p].total_opsen += Number(t.pkb_opsen_pok || 0); m[p].jumlah_transaksi++; });
      return Object.values(m).map(r => Object.assign(r, { total_realisasi: r.total_pkb_pokok + r.total_opsen }));
    },
    v_surat_spjt_bayar: () => DB.surat_spjt.filter(s => ['diserahkan', 'ditindaklanjuti'].includes(s.status_workflow)).map(s => {
      const dari = parseD(s.tgl_serah || s.tgl_draft); const t = DB.transaksi_pembayaran.filter(x => x.kendaraan_id === s.kendaraan_id && parseD(x.tgl_bayar) >= dari).sort((a, b) => a.tgl_bayar.localeCompare(b.tgl_bayar))[0];
      return Object.assign({}, s, { tgl_bayar_setelah_surat: t ? t.tgl_bayar : null });
    }),
    v_efektivitas_spjt: () => { const l = VIEWS.v_surat_spjt_bayar(); const b = l.filter(x => x.tgl_bayar_setelah_surat).length;
      return [{ total_diserahkan: l.length, total_bayar: b, persentase_efektivitas: l.length ? Math.round(100 * b / l.length) : 0 }]; },
    v_perlu_spjt_opd: () => { const t0 = today(), t60 = addDays(t0, 60);
      return DB.opd.map(o => { const ks = DB.kendaraan.filter(k => k.opd_id === o.id && k.status_kendaraan === 'aktif').map(statusRow)
          .filter(k => k.status_bayar === 'Belum Bayar' || (parseD(k.tgl_akhir_pkb) > t0 && parseD(k.tgl_akhir_pkb) <= t60 && k.status_bayar !== 'Sudah Bayar'));
        const ser = ks.filter(k => DB.surat_spjt.some(s => s.kendaraan_id === k.id && ['diserahkan', 'ditindaklanjuti'].includes(s.status_workflow))).length;
        return { opd_id: o.id, nama_opd: o.nama, jumlah_perlu_spjt: ks.length, sudah_diserahkan: ser }; }).filter(r => r.jumlah_perlu_spjt > 0); },
    v_pemutihan_aktif: () => [],
    v_param_pajak: () => [{ opsen_persen: 66, tgl_mulai_opsen: '2025-01-05', denda_persen_bulan: 1, denda_maks_bulan: 24 }]
  };
  const RPC = {
    kendaraan_halaman: () => ({ data: null, error: { code: 'PGRST202', message: 'PGRST202: kendaraan_halaman tidak tersedia di mode demo (memakai view)' } }),
    rincian_tagihan: p => { const k = DB.kendaraan.find(x => x.id === p.p_id); return { data: k ? tahunan(k) : [], error: null }; },
    cocokkan_njkb: () => ({ data: { cocok_kode: 0, cocok_nama: 0, tidak_cocok: DB.kendaraan.length, total_aktif: DB.kendaraan.length }, error: null })
  };
  const REL = { kendaraan: { opd: ['opd_id', 'opd'] }, surat_spjt: { kendaraan: ['kendaraan_id', 'kendaraan'], opd: ['opd_id', 'opd'] },
    v_status_kendaraan: { opd: ['opd_id', 'opd'] }, transaksi_pembayaran: { kendaraan: ['kendaraan_id', 'kendaraan'] },
    riwayat_mutasi: { kendaraan: ['kendaraan_id', 'kendaraan'] }, riwayat_status: { kendaraan: ['kendaraan_id', 'kendaraan'] }, riwayat_kendaraan: { kendaraan: ['kendaraan_id', 'kendaraan'] } };

  /* ---------------- query builder ---------------- */
  function parseEmbeds(sel) {           // "*, opd(nama)" / "id, kendaraan(nopol, opd(nama))"
    const out = []; let depth = 0, cur = '';
    for (const ch of String(sel || '*')) { if (ch === '(') depth++; if (ch === ')') depth--; if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch; }
    if (cur.trim()) out.push(cur.trim());
    return out.filter(p => /\(/.test(p)).map(p => { const name = p.slice(0, p.indexOf('(')).replace(/^.*:/, '').replace(/!.*/, '').trim(); return { name, inner: p.slice(p.indexOf('(') + 1, p.lastIndexOf(')')) }; });
  }
  function embed(table, rows, sel) {
    const em = parseEmbeds(sel); if (!em.length) return rows;
    return rows.map(r => { const o = Object.assign({}, r); em.forEach(e => { const rel = (REL[table] || {})[e.name];
      if (rel) { const f = DB[rel[1]].find(x => x.id === r[rel[0]]); o[e.name] = f ? embed(rel[1], [f], e.inner)[0] : null; } }); return o; });
  }
  const like = (v, pat, ci) => { const re = new RegExp('^' + String(pat).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.') + '$', ci ? 'i' : ''); return re.test(v == null ? '' : String(v)); };
  const cmp = (a, b) => (a == null ? (b == null ? 0 : -1) : b == null ? 1 : (typeof a === 'number' && typeof b === 'number') ? a - b : String(a).localeCompare(String(b)));
  function orPred(expr) {
    const parts = String(expr).split(',').map(s => s.trim()).filter(Boolean);
    return r => parts.some(p => { const [c, op, ...rest] = p.split('.'); const v = rest.join('.');
      if (op === 'ilike') return like(r[c], v, true); if (op === 'like') return like(r[c], v); if (op === 'eq') return String(r[c]) === v; if (op === 'is') return v === 'null' ? r[c] == null : String(r[c]) === v; return false; });
  }
  class Q {
    constructor(table) { this.t = table; this.f = []; this.ord = []; this.op = 'select'; this.sel = '*'; this.opts = {}; this.one = null; this.ret = false; }
    select(sel, opts) { if (this.op === 'select') { this.sel = sel || '*'; this.opts = opts || {}; } else { this.ret = true; this.sel = sel || '*'; } return this; }
    eq(c, v) { this.f.push(r => String(r[c]) === String(v)); return this; }
    neq(c, v) { this.f.push(r => String(r[c]) !== String(v)); return this; }
    in(c, arr) { const s = new Set((arr || []).map(String)); this.f.push(r => s.has(String(r[c]))); return this; }
    gt(c, v) { this.f.push(r => r[c] != null && cmp(r[c], v) > 0); return this; }
    gte(c, v) { this.f.push(r => r[c] != null && cmp(r[c], v) >= 0); return this; }
    lt(c, v) { this.f.push(r => r[c] != null && cmp(r[c], v) < 0); return this; }
    lte(c, v) { this.f.push(r => r[c] != null && cmp(r[c], v) <= 0); return this; }
    like(c, p) { this.f.push(r => like(r[c], p)); return this; }
    ilike(c, p) { this.f.push(r => like(r[c], p, true)); return this; }
    is(c, v) { this.f.push(r => (v === null ? r[c] == null : r[c] === v)); return this; }
    not(c, op, v) { if (op === 'is' && (v === null || v === 'null')) this.f.push(r => r[c] != null); else if (op === 'eq') this.f.push(r => String(r[c]) !== String(v)); return this; }
    or(expr) { this.f.push(orPred(expr)); return this; }
    match(o) { Object.keys(o).forEach(k => this.eq(k, o[k])); return this; }
    filter(c, op, v) { return this[op] ? this[op](c, v) : this; }
    order(c, o) { this.ord.push([c, !o || o.ascending !== false]); return this; }
    range(a, b) { this.rg = [a, b]; return this; }
    limit(n) { this.lim = n; return this; }
    single() { this.one = 'single'; return this; }
    maybeSingle() { this.one = 'maybe'; return this; }
    insert(v) { this.op = 'insert'; this.val = v; return this; }
    upsert(v, o) { this.op = 'upsert'; this.val = v; this.uo = o || {}; return this; }
    update(v) { this.op = 'update'; this.val = v; return this; }
    delete() { this.op = 'delete'; return this; }
    then(res, rej) { let out; try { out = this.run(); } catch (e) { out = { data: null, error: { message: String(e && e.message || e) } }; } return Promise.resolve(out).then(res, rej); }
    base() { if (VIEWS[this.t]) return VIEWS[this.t](); if (!DB[this.t]) DB[this.t] = []; return DB[this.t]; }
    run() {
      const t = this.t, match = r => this.f.every(p => p(r));
      if (this.op === 'select') {
        let rows = this.base().filter(match);
        const count = rows.length;
        this.ord.forEach(() => { }); if (this.ord.length) rows = rows.slice().sort((a, b) => { for (const [c, asc] of this.ord) { const d = cmp(a[c], b[c]); if (d) return asc ? d : -d; } return 0; });
        if (this.rg) rows = rows.slice(this.rg[0], this.rg[1] + 1);
        if (this.lim != null) rows = rows.slice(0, this.lim);
        if (this.opts.head) return { data: null, count, error: null };
        rows = embed(t, rows.map(r => Object.assign({}, r)), this.sel);
        return this.fin(rows, count);
      }
      if (VIEWS[t]) return { data: null, error: { message: 'View ' + t + ' hanya-baca' } };
      const tbl = this.base(); let changed = [];
      const arr = v => (Array.isArray(v) ? v : [v]);
      if (this.op === 'insert') arr(this.val).forEach(v => { const r = Object.assign({ id: uid(), created_at: new Date().toISOString() }, v); tbl.push(r); changed.push(r); });
      if (this.op === 'upsert') { const keys = String(this.uo.onConflict || 'id').split(',').map(s => s.trim());
        arr(this.val).forEach(v => { const ex = tbl.find(r => keys.every(k => v[k] !== undefined && String(r[k]) === String(v[k])));
          if (ex) { Object.assign(ex, v); changed.push(ex); } else { const r = Object.assign({ id: uid(), created_at: new Date().toISOString() }, v); tbl.push(r); changed.push(r); } }); }
      if (this.op === 'update') tbl.filter(match).forEach(r => { Object.assign(r, this.val); changed.push(r); });
      if (this.op === 'delete') { changed = tbl.filter(match); DB[t] = tbl.filter(r => !match(r)); }
      save();
      return this.ret ? this.fin(changed.map(r => Object.assign({}, r)), changed.length) : { data: null, error: null, count: changed.length };
    }
    fin(rows, count) {
      if (this.one === 'single') return rows.length === 1 ? { data: rows[0], error: null } : { data: null, error: { code: 'PGRST116', message: 'Baris tidak ditemukan' } };
      if (this.one === 'maybe') return { data: rows[0] || null, error: null };
      return { data: rows, count, error: null };
    }
  }

  /* ---------------- auth: langsung masuk sebagai akun demo ---------------- */
  const USER = { id: 'demo-user', email: 'demo@sapa-dinas.example', user_metadata: { nama: 'Pengguna Demo' } };
  const auth = {
    getSession: async () => ({ data: { session: sessionStorage.getItem('sapa_demo_logout') ? null : { user: USER } }, error: null }),
    getUser: async () => ({ data: { user: USER }, error: null }),
    signInWithPassword: async () => { sessionStorage.removeItem('sapa_demo_logout'); return { data: { user: USER, session: { user: USER } }, error: null }; },
    signOut: async () => { sessionStorage.setItem('sapa_demo_logout', '1'); return { error: null }; },
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() { } } } })
  };
  const client = {
    from: t => new Q(t),
    rpc: async (n, p) => (RPC[n] ? RPC[n](p || {}) : { data: null, error: { code: 'PGRST202', message: 'RPC ' + n + ' tidak tersedia di mode demo' } }),
    auth,
    channel: () => ({ on() { return this; }, subscribe() { return this; }, unsubscribe() { } }),
    removeChannel() { }
  };
  window.supabase = { createClient: () => client };
})();
