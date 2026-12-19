/* ---------------- LOG ---------------- */
async function loadLog(){
  const { data, error } = await sb.from('audit_log').select('*').order('tanggal', {ascending:false}).limit(100);
  const tbody = document.getElementById('log-tbody');
  if(error){ tbody.innerHTML = `<tr><td colspan="4">Gagal memuat: ${error.message}</td></tr>`; return; }
  tbody.innerHTML = (data||[]).map(l=>`
    <tr>
      <td>${new Date(l.tanggal).toLocaleString('id-ID')}</td>
      <td>${l.aksi}</td>
      <td>${l.entitas || '-'}</td>
      <td class="small-muted">${l.detail ? JSON.stringify(l.detail) : '-'}</td>
    </tr>`).join('') || '<tr><td colspan="4" class="small-muted" style="padding:16px">Belum ada aktivitas.</td></tr>';
}
