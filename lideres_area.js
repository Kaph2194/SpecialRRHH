// ═══════════════════════════════════════════════════════════════
// SPECIAL RRHH · MÓDULO "LÍDERES POR ÁREA" (vista 'lideres-area')
//   · Líder titular de cada área y sus suplentes en orden (1°, 2°…).
//   · Encargo automático: si el titular está de vacaciones, incapacitado,
//     con permiso de día completo, o el área quedó sin líder, el primer
//     suplente disponible recibe el acceso de líder; al volver el titular
//     (o asignarse uno nuevo) el suplente regresa a su rol.
//   · RRHH y Super Admin gestionan; Gerencia consulta.
// Base de datos: supabase_lideres_suplentes.sql · Requiere lideres.js
// ═══════════════════════════════════════════════════════════════

const LA = { filas: [], encargos: [], ok: null, filtro: 'todas' };
const laGestiona = () => ['superadmin', 'lider_rrhh', 'analista_rrhh', 'gerencia'].includes(SC.user?.role);
const laPuedeVer = () => laGestiona() || SC.user?.role === 'gerencia';
window.laPuedeVer = laPuedeVer;
const LA_MOTIVO = { vacaciones: '🏖 Vacaciones', incapacidad: '🏥 Incapacidad', permiso: '🗓 Permiso', sin_lider: '🔴 Sin líder titular' };
const laFecha = f => f ? new Date(String(f).slice(0, 10) + 'T12:00:00').toLocaleDateString('es-CO', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
const laEsc = s => VZ.esc(s ?? '');
// RRHH y Gerencia no tienen líder de área (sus roles ya cubren el área)
const laAreas = () => (SC.areas || []).filter(a => !/recursos humanos|gesti[oó]n humana|talento humano|^gerencia/i.test(a.name || ''))
  .slice().sort((a, b) => String(a.name).localeCompare(String(b.name), 'es'));
const laAreaTxt = id => { const a = (SC.areas || []).find(x => String(x.id) === String(id)); return a ? `${a.icon || ''} ${a.name}`.trim() : `Área ${id}`; };

async function laCargar() {
  const [f, e] = await Promise.all([
    sbFetch('rpc/lideres_por_area', 'POST', {}),
    sbFetch('areas_encargos', 'GET', null, '?select=*&order=created_at.desc&limit=200'),
    typeof lrCargar === 'function' ? lrCargar() : null,
  ]);
  LA.ok = f !== null && e !== null;
  LA.filas = Array.isArray(f) ? f : [];
  LA.encargos = Array.isArray(e) ? e : [];
}

// Estado de cobertura de un área
function laEstado(areaId) {
  const id = String(areaId);
  const titulares = LA.filas.filter(r => r.tipo === 'titular' && String(r.area_id) === id);
  const suplentes = LA.filas.filter(r => r.tipo === 'suplente' && String(r.area_id) === id).sort((a, b) => a.orden - b.orden);
  const enc = LA.encargos.find(x => x.estado === 'activo' && String(x.area_id) === id);
  const pend = (typeof LR !== 'undefined' ? LR.pendientes : []).find(t => String(t.area_id) === id);
  const presente = titulares.some(t => !t.ausencia);
  let k, txt, c;
  if (presente) { k = 'ok'; c = 'green'; txt = '✅ Líder presente'; }
  else if (enc) { k = 'encargo'; c = 'purple'; txt = `🟣 Encargo: ${enc.suplente_nombre}`; }
  else if (titulares.length) { k = 'ausente'; c = 'amber'; txt = '⚠️ Titular ausente sin suplente disponible'; }
  else { k = 'sin'; c = 'red'; txt = suplentes.length ? '🔴 Sin líder · suplente no disponible' : '🔴 Sin líder ni suplente'; }
  return { titulares, suplentes, enc, pend, k, txt, c, atencion: k === 'ausente' || k === 'sin' || !suplentes.length || !!pend };
}

// ═══════════════════════════════════════════════════════════════
// VISTA
// ═══════════════════════════════════════════════════════════════
async function renderLideresArea(sinRecargar) {
  const root = document.getElementById('lideres-area-root'); if (!root) return;
  if (!laPuedeVer()) { root.innerHTML = VZ.empty('Solo RRHH, Gerencia o el Super Admin ven este módulo.'); return; }
  if (!sinRecargar || LA.ok === null) { root.innerHTML = '<div class="vz-empty">Cargando líderes por área…</div>'; await laCargar(); }
  if (!LA.ok) {
    root.innerHTML = `<div class="glass-card p-4" style="border-left:4px solid var(--amber)"><b>El módulo aún no está activado.</b>
      <div class="text-sm text-muted mt-2">Ejecuta <code>supabase_lideres_suplentes.sql</code> en Supabase → SQL Editor.</div></div>`;
    return;
  }
  const areas = laAreas(), est = areas.map(a => ({ a, e: laEstado(a.id) }));
  const cnt = k => est.filter(x => x.e.k === k).length;
  const kpis = [
    VZ.kpi({ label: 'Áreas', value: VZ.num(areas.length), icon: '🏢', tone: 'navy' }),
    VZ.kpi({ label: 'Con líder presente', value: VZ.num(cnt('ok')), icon: '✅', tone: 'green' }),
    VZ.kpi({ label: 'Cubiertas por suplente', value: VZ.num(cnt('encargo')), icon: '🟣', tone: 'purple', sub: 'encargos activos' }),
    VZ.kpi({ label: 'Sin cobertura', value: VZ.num(cnt('ausente') + cnt('sin')), icon: '🔴', tone: cnt('ausente') + cnt('sin') ? 'red' : 'green', sub: 'sin líder presente ni encargo' }),
    VZ.kpi({ label: 'Áreas sin suplente', value: VZ.num(est.filter(x => !x.e.suplentes.length).length), icon: '👥', tone: 'amber' }),
  ].join('');
  const lista = LA.filtro === 'atencion' ? est.filter(x => x.e.atencion) : est;
  root.innerHTML = `
    <div class="vz-head">
      <h2>Líderes por área<small>Líder titular y suplentes de cada área · una persona puede liderar varias áreas · si el titular no está, el primer suplente disponible de esa área asume como encargado</small></h2>
      <div class="vz-head-actions">${VZ.toggle(LA.filtro, [{ k: 'todas', t: 'Todas' }, { k: 'atencion', t: '⚠️ Requieren atención' }], 'laFiltrar')}
        <button class="btn btn-ghost btn-sm" onclick="laCSV()">⬇️ CSV</button></div>
    </div>
    <div class="vz-kpis">${kpis}</div>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(330px,1fr));gap:14px;margin-bottom:14px">
      ${lista.map(({ a, e }) => laTarjeta(a, e)).join('') || VZ.empty('Todas las áreas tienen líder y suplente. 🎉')}
    </div>
    <div class="vz-grid">${VZ.panel('Historial de encargos', laHistorial(), { sub: 'Quién cubrió cada área y por qué', span: 12 })}</div>
    <div class="text-xs text-muted" style="margin-top:8px">El encargo se revisa al iniciar sesión, al cambiar líderes o suplentes y cada día a las 00:05 y 06:00. La persona encargada debe cerrar sesión y volver a entrar para ver sus opciones de líder.</div>`;
}
window.renderLideresArea = renderLideresArea;
function laFiltrar(k) { LA.filtro = k; renderLideresArea(true); }
window.laFiltrar = laFiltrar;

// Otras áreas que lidera la persona (titular o encargada)
function laOtrasAreas(userId, areaId) {
  const tit = LA.filas.filter(r => r.tipo === 'titular' && r.user_id === userId && String(r.area_id) !== String(areaId)).map(r => r.area_id);
  const enc = LA.encargos.filter(x => x.estado === 'activo' && x.suplente_user_id === userId && String(x.area_id) !== String(areaId)).map(x => x.area_id);
  return { tit, enc };
}

// Correo que se muestra: el corporativo, o un aviso si solo tiene el personal
function laCorreoTxt(r) {
  const c = String(r.correo || '');
  const corporativo = typeof lrCorreoValido === 'function' ? lrCorreoValido(c) : /@specialcar\.com\.co$/i.test(c);
  if (corporativo) return '✉️ ' + laEsc(c);
  return `<span style="color:#b45309" title="${laEsc(c)}">⚠️ Sin correo corporativo${c ? ' (tiene uno personal)' : ''}</span>`;
}
// Registrar el correo corporativo desde este módulo (perfiles.correo_corporativo;
// el correo personal de la cuenta y de la ficha no se tocan)
function laCorreo(userId, nombre) {
  if (typeof lrPedirCorreo !== 'function') return;
  lrPedirCorreo(userId, nombre);
}
window.laCorreo = laCorreo;

function laTarjeta(a, e) {
  const g = laGestiona();
  const persona = (r, extra = '') => {
    const o = laOtrasAreas(r.user_id, a.id);
    const otras = [...o.tit.map(id => laAreaTxt(id)), ...o.enc.map(id => laAreaTxt(id) + ' (encargo)')];
    return `<div style="display:flex;gap:6px;align-items:center;padding:6px 0;border-top:1px solid #eef1f7;font-size:12px;flex-wrap:wrap">
      <div style="flex:1;min-width:140px"><b>${extra}${laEsc(r.nombre)}</b><div class="text-xs text-muted" style="overflow:hidden;text-overflow:ellipsis">${laCorreoTxt(r)}</div>
        ${otras.length ? `<div class="text-xs" style="color:#4f46e5">También lidera: ${laEsc(otras.join(' · '))}</div>` : ''}</div>
      ${r.encargado ? '<span class="vz-chip c-purple">Encargado</span>' : ''}
      ${r.ausencia ? `<span class="vz-chip c-amber">${LA_MOTIVO[r.ausencia] || laEsc(r.ausencia)}${r.ausencia_hasta ? ' · hasta ' + laFecha(r.ausencia_hasta) : ''}</span>` : ''}
      ${g && r.user_id ? `<button class="btn btn-ghost btn-sm" title="Registrar o cambiar su correo corporativo (no modifica su correo personal)" onclick="laCorreo('${laEsc(r.user_id)}','${laEsc(String(r.nombre || '').replace(/'/g, ''))}')">✉️</button>` : ''}
      ${g ? (r.tipo === 'titular'
        ? `<button class="btn btn-ghost btn-sm" title="Quitar como líder de esta área" onclick="laQuitarTitular('${r.user_id}','${a.id}')">✕</button>`
        : `<button class="btn btn-ghost btn-sm" title="Subir" onclick="laMover('${r.ref_id}',-1)">↑</button><button class="btn btn-ghost btn-sm" title="Bajar" onclick="laMover('${r.ref_id}',1)">↓</button><button class="btn btn-ghost btn-sm" title="Quitar suplente" onclick="laQuitarSuplente('${r.ref_id}')">✕</button>`) : ''}
    </div>`;
  };
  const colores = { green: '#16a34a', purple: '#7c3aed', amber: '#f59e0b', red: '#dc2626' };
  return `<div class="glass-card" style="padding:14px 16px;border-left:4px solid ${colores[e.c]}">
    <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start;margin-bottom:6px">
      <div style="font-weight:700;color:var(--navy)">${laEsc(a.icon || '')} ${laEsc(a.name)}</div>
      <span class="vz-chip c-${e.c}" style="white-space:normal;text-align:right">${laEsc(e.txt)}</span></div>
    ${e.enc ? `<div class="text-xs" style="background:#f5f3ff;border-radius:6px;padding:6px 8px;margin-bottom:6px">
      ${LA_MOTIVO[e.enc.motivo] || laEsc(e.enc.motivo)}${e.enc.titular_nombre ? ' de ' + laEsc(e.enc.titular_nombre) : ''} · desde ${laFecha(e.enc.desde)}${e.enc.hasta ? ' hasta ' + laFecha(e.enc.hasta) : ''}</div>` : ''}
    ${e.pend ? `<div class="text-xs" style="background:#fef2f2;border-radius:6px;padding:6px 8px;margin-bottom:6px;display:flex;gap:6px;align-items:center">
      <span style="flex:1">Tarea pendiente: elegir líder (antes ${laEsc(e.pend.lider_saliente_nombre || '—')})</span>
      ${g ? `<button class="btn btn-primary btn-sm" onclick="lrElegir('${e.pend.id}')">Elegir</button>` : ''}</div>` : ''}
    <div class="text-xs" style="font-weight:700;color:#64748b;text-transform:uppercase;margin-top:4px">Líder titular</div>
    ${e.titulares.map(r => persona(r)).join('') || '<div class="text-xs text-muted" style="padding:6px 0">Sin líder titular</div>'}
    <div class="text-xs" style="font-weight:700;color:#64748b;text-transform:uppercase;margin-top:8px">Suplentes</div>
    ${e.suplentes.map((r, i) => persona(r, `${i + 1}° `)).join('') || '<div class="text-xs text-muted" style="padding:6px 0">Sin suplentes</div>'}
    ${g ? `<div class="flex gap-2" style="margin-top:8px;flex-wrap:wrap">
      <button class="btn btn-ghost btn-sm" onclick="laFormPersona('titular','${a.id}')">👤 ${e.titulares.length ? 'Cambiar titular' : 'Asignar titular'}</button>
      <button class="btn btn-ghost btn-sm" onclick="laFormPersona('suplente','${a.id}')">+ Suplente</button></div>` : ''}
  </div>`;
}

function laHistorial() {
  if (!LA.encargos.length) return VZ.empty('Aún no hay encargos registrados.');
  return `<div class="table-wrap" style="max-height:320px;overflow:auto"><table class="data-table" style="font-size:12px">
    <thead><tr><th>Área</th><th>Encargado</th><th>Cubrió a</th><th>Motivo</th><th>Desde</th><th>Hasta</th><th>Estado</th><th>Nota</th></tr></thead>
    <tbody>${LA.encargos.slice(0, 80).map(x => `<tr><td>${laEsc(laAreaTxt(x.area_id))}</td><td><b>${laEsc(x.suplente_nombre)}</b></td><td>${laEsc(x.titular_nombre || '—')}</td>
      <td>${LA_MOTIVO[x.motivo] || laEsc(x.motivo)}</td><td>${laFecha(x.desde)}</td><td>${x.hasta ? laFecha(x.hasta) : (x.estado === 'activo' ? 'hasta asignar líder' : '—')}</td>
      <td><span class="vz-chip ${x.estado === 'activo' ? 'c-purple' : 'c-slate'}">${x.estado === 'activo' ? 'Activo' : 'Finalizado'}</span></td><td class="text-xs">${laEsc(x.nota || '')}</td></tr>`).join('')}</tbody></table></div>`;
}

// ═══════════════════════════════════════════════════════════════
// ACCIONES
// ═══════════════════════════════════════════════════════════════
function laFormPersona(tipo, areaId) {
  if (!laGestiona()) return;
  const e = laEstado(areaId), ocupados = new Set([...e.titulares, ...e.suplentes].map(r => r.emp_id).filter(Boolean));
  const activos = SC.empleados.filter(x => (x.status || 'activo') === 'activo' && !ocupados.has(x.id)).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  const del = activos.filter(x => String(x.areaId) === String(areaId)), otros = activos.filter(x => String(x.areaId) !== String(areaId));
  const opt = x => `<option value="${x.id}" data-txt="${laEsc((x.name + ' ' + (x.cargo || '') + ' ' + (x.cedula || '')).toLowerCase())}">${laEsc(x.name)}${x.cargo ? ' · ' + laEsc(x.cargo) : ''}</option>`;
  const esTit = tipo === 'titular';
  gdModal(`${esTit ? '👤 Líder titular' : '👥 Nuevo suplente'} · ${laAreaTxt(areaId)}`, `
    <div class="text-sm" style="margin-bottom:10px">${esTit
      ? 'El líder titular gestiona el equipo del área (aprobaciones, novedades, comité). Una persona puede ser titular de varias áreas: conserva las que ya lidera.'
      : `Si el titular no está, el suplente asume automáticamente como encargado del área. Quedará como suplente <b>${e.suplentes.length + 1}°</b>.`}</div>
    <div class="form-group"><label class="form-label">Colaborador *</label>
      <input class="form-input mb-2" placeholder="🔍 Buscar por nombre, cargo o cédula…" oninput="laFiltrarOpc(this.value)">
      <select class="form-select" id="la-emp" size="8" style="height:auto">
        ${del.length ? `<optgroup label="Del área">${del.map(opt).join('')}</optgroup>` : ''}
        <optgroup label="Otras áreas">${otros.map(opt).join('')}</optgroup></select></div>
    ${esTit ? `<div class="form-group"><label class="form-label">Correo corporativo *</label>
        <input class="form-input" id="la-correo" type="email" placeholder="nombre@specialcar.com.co"></div>
      ${e.titulares.length ? `<label class="text-sm" style="display:flex;gap:8px;align-items:center;margin-bottom:10px;cursor:pointer"><input type="checkbox" id="la-reemp" checked>
        Reemplazar al titular actual (${e.titulares.map(t => laEsc(t.nombre)).join(', ')})</label>` : ''}` : ''}
    <div id="la-err" class="text-xs" style="color:var(--red);margin-bottom:8px"></div>
    <div class="flex gap-3"><button class="btn btn-ghost" style="flex:1" onclick="gdCerrar()">Cancelar</button>
      <button class="btn btn-primary" style="flex:1" id="la-btn" onclick="laGuardarPersona('${tipo}','${areaId}')">${esTit ? '👤 Asignar líder' : '👥 Agregar suplente'}</button></div>
    <div class="text-xs text-muted" style="margin-top:8px">La persona debe tener cuenta de acceso; si no la tiene, créala desde su ficha de empleado.</div>`, 620);
}
window.laFormPersona = laFormPersona;
function laFiltrarOpc(q) { q = q.toLowerCase(); document.querySelectorAll('#la-emp option').forEach(o => { o.hidden = !o.dataset.txt.includes(q); }); }
window.laFiltrarOpc = laFiltrarOpc;

async function laGuardarPersona(tipo, areaId) {
  const empId = document.getElementById('la-emp')?.value, err = document.getElementById('la-err'), set = m => { if (err) err.innerHTML = m; };
  if (!empId) { set('Elige a la persona.'); return; }
  let r;
  const btn = document.getElementById('la-btn');
  if (tipo === 'titular') {
    const correo = (document.getElementById('la-correo')?.value || '').trim().toLowerCase();
    if (!lrCorreoValido(correo)) { set('Escribe el correo corporativo del líder (no un correo personal).'); return; }
    if (btn) btn.disabled = true;
    r = await lrRpc('asignar_lider_area', { p_area: String(areaId), p_emp_id: empId, p_correo: correo, p_reemplazar: !!document.getElementById('la-reemp')?.checked });
  } else {
    if (btn) btn.disabled = true;
    r = await lrRpc('suplente_agregar', { p_area: String(areaId), p_emp_id: empId, p_orden: null });
  }
  if (btn) btn.disabled = false;
  if (!r.ok) {
    set(laEsc(String(r.error).replace('SIN_CUENTA: ', '')) + (/SIN_CUENTA/.test(r.error) ? `<br><button class="btn btn-ghost btn-sm mt-2" onclick="gdCerrar();pendIr('empleados','${empId}','info')">Abrir la ficha del empleado →</button>` : ''));
    return;
  }
  if (typeof registrarAuditoria === 'function') registrarAuditoria(tipo === 'titular' ? 'asignar_lider' : 'agregar_suplente', 'area', String(areaId), r.data);
  showNotif(tipo === 'titular' ? `👤 ${r.data} es ahora líder de ${laAreaTxt(areaId)}` : `👥 ${r.data} quedó como suplente de ${laAreaTxt(areaId)}`);
  gdCerrar(); renderLideresArea();
}
window.laGuardarPersona = laGuardarPersona;

async function laQuitarTitular(userId, areaId) {
  const t = LA.filas.find(r => r.tipo === 'titular' && r.user_id === userId && (areaId == null || String(r.area_id) === String(areaId))); if (!t) return;
  const otras = laOtrasAreas(userId, t.area_id).tit;
  const motivo = prompt(`¿Por qué deja de ser líder de ${laAreaTxt(t.area_id)} ${t.nombre}?`
    + (otras.length ? `\n(Sigue como líder de ${otras.map(laAreaTxt).join(', ')}.)` : '')
    + `\n(Si el área queda sin líder se crea la tarea de reemplazo y el suplente asume mientras tanto.)`, 'Cambio de cargo');
  if (motivo === null) return;
  const r = await lrRpc('quitar_lider_area', { p_user: userId, p_motivo: motivo || 'retirado del cargo', p_area: String(t.area_id) });
  if (!r.ok) { showNotif(r.error, 'error'); return; }
  showNotif(`${t.nombre} ya no es líder de ${laAreaTxt(t.area_id)}`); renderLideresArea();
}
async function laQuitarSuplente(id) {
  const s = LA.filas.find(r => r.tipo === 'suplente' && r.ref_id === id); if (!s) return;
  if (!confirm(`¿Quitar a ${s.nombre} como suplente de ${laAreaTxt(s.area_id)}?${s.encargado ? '\n\nEstá encargado del área: volverá a su rol anterior.' : ''}`)) return;
  const r = await lrRpc('suplente_quitar', { p_id: id });
  if (!r.ok) { showNotif(r.error, 'error'); return; }
  showNotif('Suplente quitado'); renderLideresArea();
}
async function laMover(id, dir) {
  const s = LA.filas.find(r => r.ref_id === id); if (!s) return;
  const sups = LA.filas.filter(r => r.tipo === 'suplente' && String(r.area_id) === String(s.area_id)).sort((a, b) => a.orden - b.orden);
  const i = sups.findIndex(r => r.ref_id === id), j = i + dir;
  if (j < 0 || j >= sups.length) return;
  [sups[i], sups[j]] = [sups[j], sups[i]];
  const rs = await Promise.all(sups.map((r, k) => lrRpc('suplente_orden', { p_id: r.ref_id, p_orden: k + 1 })));
  const fallo = rs.find(r => !r.ok); if (fallo) showNotif(fallo.error, 'error');
  renderLideresArea();
}
window.laQuitarTitular = laQuitarTitular; window.laQuitarSuplente = laQuitarSuplente; window.laMover = laMover;

function laCSV() {
  const q = s => `"${String(s ?? '').replace(/"/g, '""')}"`;
  const sinIcono = t => String(t || '').replace(/^\S+\s/, '');
  const filas = [['Área', 'Tipo', 'Orden', 'Nombre', 'Correo', 'Ausencia', 'Hasta', 'Encargado', 'Cobertura'].map(q).join(';')];
  laAreas().forEach(a => { const e = laEstado(a.id), rows = [...e.titulares, ...e.suplentes];
    if (!rows.length) filas.push([a.name, '', '', '', '', '', '', '', sinIcono(e.txt)].map(q).join(';'));
    rows.forEach(r => filas.push([a.name, r.tipo === 'titular' ? 'Titular' : 'Suplente', r.tipo === 'titular' ? '' : r.orden, r.nombre, r.correo,
      r.ausencia ? sinIcono(LA_MOTIVO[r.ausencia] || r.ausencia) : '', r.ausencia_hasta || '', r.encargado ? 'Sí' : '', sinIcono(e.txt)].map(q).join(';'))); });
  const el = document.createElement('a');
  el.href = URL.createObjectURL(new Blob(['﻿' + filas.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  el.download = `Lideres_por_area_${new Date().toISOString().slice(0, 10)}.csv`; document.body.appendChild(el); el.click();
  setTimeout(() => { URL.revokeObjectURL(el.href); el.remove(); }, 500);
}
window.laCSV = laCSV;

// ─── Aviso al encargado al iniciar sesión ───────────────────
async function laAvisoEncargo() {
  if (SC.user?.role !== 'lider_area' || !SC.user?.id) return;
  const r = await sbFetch('areas_encargos', 'GET', null, `?suplente_user_id=eq.${encodeURIComponent(SC.user.id)}&estado=eq.activo&select=*`);
  const encs = Array.isArray(r) ? r : []; if (!encs.length) return;
  SC.user.encargo = encs[0]; SC.user.encargos = encs;
  // Solo encargado (sin áreas propias como titular)
  const titular = Object.values(SC.user.areasTipo || {}).includes('titular');
  const rol = document.getElementById('sf-role'); if (rol) rol.textContent = titular ? 'Líder de área · con encargo' : 'Líder encargado';
  showNotif(`👥 Estás encargado como líder de ${encs.map(e => laAreaTxt(e.area_id) + (e.hasta ? ' (hasta el ' + laFecha(e.hasta) + ')' : '')).join(', ')}.`);
}
window.laAvisoEncargo = laAvisoEncargo;
window.LA = LA;
