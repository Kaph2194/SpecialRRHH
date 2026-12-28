// ═══════════════════════════════════════════════════════════════
// SPECIAL RRHH · PERIODOS LABORALES (REINGRESOS)
// En la ficha del colaborador (pestaña Información) muestra el periodo
// actual y los anteriores. RRHH agrega, corrige o elimina periodos
// anteriores y registra reingresos. La regla está en Supabase
// (supabase_periodos_laborales.sql).
// ═══════════════════════════════════════════════════════════════

const PL = { porEmp: {} };
const plRol = () => SC.user?.role;
function plPuedeVer()    { return ['superadmin', 'analista_rrhh', 'lider_rrhh', 'gerencia', 'juridico'].includes(plRol()); }
function plPuedeEditar() { return ['superadmin', 'analista_rrhh', 'lider_rrhh', 'gerencia'].includes(plRol()); }
const plE = s => (typeof escH === 'function' ? escH(s) : String(s ?? ''));
const plEmpresa = id => (SC.empresas || []).find(e => e.id === id)?.name || (id || '—');
const plArea = id => (SC.areas || []).find(a => String(a.id) === String(id))?.name || '—';
const plFechaOk = f => /^\d{4}-\d{2}-\d{2}$/.test(String(f || ''));
const plFecha = f => plFechaOk(f) ? new Date(f + 'T12:00:00').toLocaleDateString('es-CO', { day: '2-digit', month: 'short', year: 'numeric' }) : (f || '—');

// Días entre dos fechas (o hasta hoy)
function plDias(desde, hasta) {
  if (!plFechaOk(desde)) return 0;
  const a = new Date(desde + 'T12:00:00'), b = hasta && plFechaOk(hasta) ? new Date(hasta + 'T12:00:00') : new Date();
  return Math.max(0, Math.round((b - a) / 86400000) + 1);
}
function plDuracion(dias) {
  if (!dias) return '—';
  const a = Math.floor(dias / 365), m = Math.floor((dias % 365) / 30.4);
  if (!a && !m) return dias + ' d';
  return [a ? a + ' a' : '', m ? m + ' m' : ''].filter(Boolean).join(' ');
}

async function plCargar(empId) {
  const r = await sbFetch('empleados_periodos', 'GET', null, `?emp_id=eq.${encodeURIComponent(empId)}&select=*&order=fecha_ingreso.desc`);
  PL.porEmp[empId] = r === null ? null : r;
  return PL.porEmp[empId];
}

async function empPeriodosRender(emp) {
  const box = document.getElementById('emp-periodos');
  if (!box || !emp) return;
  if (!plPuedeVer()) { box.innerHTML = ''; return; }
  box.innerHTML = '<div class="glass-card p-5 text-sm text-muted">Cargando periodos laborados…</div>';
  const prev = await plCargar(emp.id);
  if (SC.currentEmpId !== emp.id || !document.getElementById('emp-periodos')) return;
  if (prev === null) { box.innerHTML = ''; return; }   // tabla aún no creada
  const ed = plPuedeEditar();
  const retirado = emp.status === 'retirado';
  const actual = { actual: true, empresa_id: emp.empresaId, cargo: emp.cargo, area_id: emp.areaId,
                   fecha_ingreso: emp.fechaIngreso, fecha_retiro: retirado ? emp.fechaRetiro : null, motivo_retiro: emp.motivoRetiro || '' };
  const filas = [actual, ...prev];
  const total = filas.reduce((s, p) => s + plDias(p.fecha_ingreso, p.fecha_retiro), 0);
  const fila = p => {
    const estado = p.actual
      ? (retirado ? '<span class="badge badge-red">Último · retirado</span>' : '<span class="badge badge-green">Actual</span>')
      : '<span class="badge badge-grey">Anterior</span>';
    const retiro = p.fecha_retiro ? plFecha(p.fecha_retiro)
      : (p.actual && !retirado ? '<i class="text-muted">Vigente</i>' : '<span style="color:#b45309">Sin dato</span>');
    return `<tr>
      <td>${estado}</td>
      <td style="white-space:nowrap">${plFecha(p.fecha_ingreso)}</td>
      <td style="white-space:nowrap">${retiro}</td>
      <td style="white-space:nowrap">${plDuracion(plDias(p.fecha_ingreso, p.fecha_retiro))}</td>
      <td class="text-xs">${plE(plEmpresa(p.empresa_id))}</td>
      <td class="text-xs">${plE(p.cargo || '—')}<div class="text-muted">${plE(plArea(p.area_id))}</div></td>
      <td class="text-xs">${plE(p.motivo_retiro || '—')}${p.notas ? `<div class="text-muted">${plE(p.notas)}</div>` : ''}</td>
      <td style="white-space:nowrap">${!p.actual && ed ? `<button class="btn btn-ghost btn-sm" title="Corregir" onclick="plEditar('${plE(emp.id)}','${plE(p.id)}')">✏️</button>
        <button class="btn btn-ghost btn-sm" title="Eliminar" onclick="plEliminar('${plE(emp.id)}','${plE(p.id)}')">🗑</button>` : ''}</td></tr>`;
  };
  box.innerHTML = `
    <div class="glass-card p-5">
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:10px">
        <div style="font-weight:700;font-size:14px;color:var(--navy);flex:1">🗓 Periodos laborados
          ${prev.length ? `<span class="badge badge-blue" style="margin-left:6px">🔁 Reingreso · ${prev.length + 1} periodos</span>` : ''}
          <div class="text-xs text-muted" style="font-weight:400">Tiempo total en el grupo: <b>${plDuracion(total)}</b></div></div>
        ${ed ? `<button class="btn btn-ghost btn-sm" onclick="plNuevo('${plE(emp.id)}')">＋ Periodo anterior</button>` : ''}
        ${ed && retirado ? `<button class="btn btn-primary btn-sm" onclick="plReingreso('${plE(emp.id)}')">🔁 Registrar reingreso</button>` : ''}
      </div>
      <div style="overflow:auto"><table class="data-table" style="width:100%;font-size:12.5px">
        <thead><tr><th>Periodo</th><th>Ingreso</th><th>Retiro</th><th>Duración</th><th>Empresa</th><th>Cargo / área</th><th>Motivo de retiro</th><th></th></tr></thead>
        <tbody>${filas.map(fila).join('')}</tbody></table></div>
    </div>`;
}
window.empPeriodosRender = empPeriodosRender;

// ─── Modal ───────────────────────────────────────────────────
function plModal(titulo, html) {
  let m = document.getElementById('modal-pl');
  if (!m) {
    m = document.createElement('div'); m.className = 'modal-overlay'; m.id = 'modal-pl';
    m.innerHTML = `<div class="modal" style="width:96vw;max-width:620px"><div class="modal-header"><div class="modal-title" id="pl-titulo"></div>
      <button class="modal-close" onclick="closeModal('modal-pl')">✕</button></div><div class="modal-body" id="pl-body"></div></div>`;
    document.body.appendChild(m);
  }
  document.getElementById('pl-titulo').textContent = titulo;
  document.getElementById('pl-body').innerHTML = html;
  openModal('modal-pl');
}
function plCampos(p = {}, emp = {}) {
  const empresas = SC.empresas || [], areas = SC.areas || [];
  return `
    <div class="form-row">
      <div class="form-group"><label class="form-label">Fecha de ingreso *</label><input type="date" class="form-input" id="pl-fi" value="${plE(p.fecha_ingreso || '')}"></div>
      <div class="form-group"><label class="form-label">Fecha de retiro *</label><input type="date" class="form-input" id="pl-fr" value="${plE(p.fecha_retiro || '')}"></div></div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Empresa</label><select class="form-select" id="pl-emp">${empresas.map(e =>
        `<option value="${plE(e.id)}" ${e.id === (p.empresa_id || emp.empresaId) ? 'selected' : ''}>${plE(e.name)}</option>`).join('')}</select></div>
      <div class="form-group"><label class="form-label">Área</label><select class="form-select" id="pl-area"><option value="">—</option>${areas.map(a =>
        `<option value="${plE(a.id)}" ${String(a.id) === String(p.area_id ?? emp.areaId ?? '') ? 'selected' : ''}>${plE(a.name)}</option>`).join('')}</select></div></div>
    <div class="form-group"><label class="form-label">Cargo</label><input class="form-input" id="pl-cargo" value="${plE(p.cargo ?? emp.cargo ?? '')}"></div>
    <div class="form-group"><label class="form-label">Motivo de retiro</label><input class="form-input" id="pl-motivo" placeholder="Renuncia voluntaria, fin de contrato…" value="${plE(p.motivo_retiro || '')}"></div>
    <div class="form-group"><label class="form-label">Notas</label><input class="form-input" id="pl-notas" value="${plE(p.notas || '')}"></div>`;
}
function plLeer() {
  const fi = document.getElementById('pl-fi').value, fr = document.getElementById('pl-fr').value;
  if (!fi || !fr) { showNotif('Indica la fecha de ingreso y la de retiro del periodo', 'error'); return null; }
  if (fr < fi) { showNotif('La fecha de retiro no puede ser anterior al ingreso', 'error'); return null; }
  const area = document.getElementById('pl-area').value;
  return { fecha_ingreso: fi, fecha_retiro: fr, empresa_id: document.getElementById('pl-emp').value || null,
           area_id: area ? Number(area) : null, cargo: document.getElementById('pl-cargo').value.trim(),
           motivo_retiro: document.getElementById('pl-motivo').value.trim(), notas: document.getElementById('pl-notas').value.trim() };
}
// Un periodo anterior no puede cruzarse con el actual ni con otro
function plCruce(emp, d, idPropio) {
  const choca = (a1, b1, a2, b2) => a1 <= (b2 || '9999-12-31') && a2 <= (b1 || '9999-12-31');
  if (plFechaOk(emp.fechaIngreso) && choca(d.fecha_ingreso, d.fecha_retiro, emp.fechaIngreso, emp.status === 'retirado' ? emp.fechaRetiro : null))
    return 'Ese periodo se cruza con el periodo actual (ingreso ' + plFecha(emp.fechaIngreso) + ').';
  const o = (PL.porEmp[emp.id] || []).filter(p => p.id !== idPropio).find(p => choca(d.fecha_ingreso, d.fecha_retiro, p.fecha_ingreso, p.fecha_retiro));
  return o ? 'Ese periodo se cruza con otro ya registrado (' + plFecha(o.fecha_ingreso) + ' – ' + plFecha(o.fecha_retiro) + ').' : '';
}
const plBotones = accion => `<div class="flex gap-3 mt-2"><button class="btn btn-ghost" style="flex:1" onclick="closeModal('modal-pl')">Cancelar</button>
  <button class="btn btn-primary" style="flex:1" id="pl-btn" onclick="${accion}">💾 Guardar</button></div>`;

function plNuevo(empId) {
  const emp = SC.empleados.find(e => e.id === empId); if (!emp || !plPuedeEditar()) return;
  plModal('＋ Periodo anterior · ' + emp.name, `<div class="text-xs text-muted mb-2">Registra un periodo en el que la persona trabajó antes en el grupo. El periodo actual no cambia.</div>`
    + plCampos({}, emp) + plBotones(`plGuardar('${plE(empId)}')`));
}
function plEditar(empId, id) {
  const emp = SC.empleados.find(e => e.id === empId), p = (PL.porEmp[empId] || []).find(x => x.id === id);
  if (!emp || !p || !plPuedeEditar()) return;
  plModal('✏️ Corregir periodo · ' + emp.name, plCampos(p, emp) + plBotones(`plGuardar('${plE(empId)}','${plE(id)}')`));
}
async function plGuardar(empId, id) {
  const emp = SC.empleados.find(e => e.id === empId); if (!emp) return;
  const datos = plLeer(); if (!datos) return;
  const cruce = plCruce(emp, datos, id); if (cruce) { showNotif(cruce, 'error'); return; }
  const btn = document.getElementById('pl-btn'); if (btn) btn.disabled = true;
  const r = id
    ? await sbFetch('empleados_periodos', 'PATCH', datos, `?id=eq.${encodeURIComponent(id)}`)
    : await sbFetch('empleados_periodos', 'POST', { ...datos, emp_id: empId, fuente: 'manual', creado_por: SC.user?.name || '' }, '', { Prefer: 'return=minimal' });
  if (btn) btn.disabled = false;
  if (r === null) return;
  closeModal('modal-pl'); showNotif('✅ Periodo guardado');
  empPeriodosRender(emp);
}
async function plEliminar(empId, id) {
  const emp = SC.empleados.find(e => e.id === empId), p = (PL.porEmp[empId] || []).find(x => x.id === id);
  if (!emp || !p || !confirm(`¿Eliminar el periodo ${plFecha(p.fecha_ingreso)} – ${plFecha(p.fecha_retiro)}?`)) return;
  const r = await sbFetch('empleados_periodos', 'DELETE', null, `?id=eq.${encodeURIComponent(id)}`);
  if (r === null) return;
  showNotif('🗑 Periodo eliminado'); empPeriodosRender(emp);
}
window.plNuevo = plNuevo; window.plEditar = plEditar; window.plGuardar = plGuardar; window.plEliminar = plEliminar;

// ─── Reingreso ───────────────────────────────────────────────
function plReingreso(empId) {
  const emp = SC.empleados.find(e => e.id === empId); if (!emp || !plPuedeEditar() || emp.status !== 'retirado') return;
  const empresas = SC.empresas || [], areas = SC.areas || [];
  plModal('🔁 Registrar reingreso · ' + emp.name, `
    <div class="info-box" style="font-size:12px;margin-bottom:12px">El periodo actual (${plFecha(emp.fechaIngreso)} – ${plFecha(emp.fechaRetiro)}) pasa al historial
      y la ficha queda <b>activa</b> con el nuevo ingreso. Documentos, permisos e historial se conservan; las vacaciones del nuevo periodo empiezan en cero.</div>
    <div class="form-group"><label class="form-label">Motivo del retiro anterior</label><input class="form-input" id="pl-rmot" value="${plE(emp.motivoRetiro || '')}" placeholder="Renuncia voluntaria, fin de contrato…"></div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Fecha del nuevo ingreso *</label><input type="date" class="form-input" id="pl-rfi"></div>
      <div class="form-group"><label class="form-label">Empresa</label><select class="form-select" id="pl-remp">${empresas.map(e =>
        `<option value="${plE(e.id)}" ${e.id === emp.empresaId ? 'selected' : ''}>${plE(e.name)}</option>`).join('')}</select></div></div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Cargo</label><input class="form-input" id="pl-rcargo" value="${plE(emp.cargo || '')}"></div>
      <div class="form-group"><label class="form-label">Área</label><select class="form-select" id="pl-rarea">${areas.map(a =>
        `<option value="${plE(a.id)}" ${String(a.id) === String(emp.areaId) ? 'selected' : ''}>${plE(a.name)}</option>`).join('')}</select></div></div>
    <div class="flex gap-3 mt-2"><button class="btn btn-ghost" style="flex:1" onclick="closeModal('modal-pl')">Cancelar</button>
      <button class="btn btn-primary" style="flex:1" id="pl-btn" onclick="plConfirmarReingreso('${plE(empId)}')">🔁 Registrar reingreso</button></div>`);
}
async function plConfirmarReingreso(empId) {
  const fi = document.getElementById('pl-rfi').value;
  if (!fi) { showNotif('Indica la fecha del nuevo ingreso', 'error'); return; }
  const btn = document.getElementById('pl-btn'); if (btn) btn.disabled = true;
  const r = await sbFetch('rpc/empleado_reingreso', 'POST', {
    p_emp: empId, p_fecha_ingreso: fi, p_empresa: document.getElementById('pl-remp').value || null,
    p_cargo: document.getElementById('pl-rcargo').value.trim() || null,
    p_area: Number(document.getElementById('pl-rarea').value) || null,
    p_motivo_anterior: document.getElementById('pl-rmot').value.trim() || null });
  if (btn) btn.disabled = false;
  if (r === null) return;
  const fila = await sbFetch('empleados', 'GET', null, `?id=eq.${encodeURIComponent(empId)}&select=*`);
  if (fila?.[0] && typeof dbToEmp === 'function') {
    const i = SC.empleados.findIndex(e => e.id === empId);
    if (i >= 0) SC.empleados[i] = dbToEmp(fila[0]); else SC.empleados.push(dbToEmp(fila[0]));
  }
  closeModal('modal-pl'); showNotif('🔁 Reingreso registrado: el colaborador está activo de nuevo');
  if (typeof openEmpleadoDetail === 'function') openEmpleadoDetail(empId);
}
window.plReingreso = plReingreso; window.plConfirmarReingreso = plConfirmarReingreso;
