// ═══════════════════════════════════════════════════════════════
// SPECIAL RRHH · LÍDERES DE ÁREA
//   · Pide el correo corporativo a los líderes (y Gerencia / Líder
//     RRHH) al iniciar sesión: es el correo al que llegan las
//     invitaciones del Comité de Líderes.
//   · Áreas sin líder: cuando un líder se retira o se desactiva su
//     cuenta, Supabase le quita el rol y crea una tarea pendiente.
//     RRHH o el Super Admin eligen el reemplazo desde el Centro de
//     Pendientes, la Gestión de usuarios o la notificación 🔔.
//     Si la persona elegida aún no tiene cuenta, la tarea sigue
//     pendiente hasta que se cree.
// Base de datos: supabase_lideres_area.sql
// ═══════════════════════════════════════════════════════════════

const LR = { pendientes: [], lideres: [], ok: null };
const LR_GESTIONA = () => ['superadmin', 'lider_rrhh', 'analista_rrhh', 'gerencia'].includes(SC.user?.role);
const LR_PIDE_CORREO = () => ['lider_area', 'lider_rrhh', 'gerencia'].includes(SC.user?.role);
const LR_PERSONALES = ['gmail.com', 'hotmail.com', 'hotmail.es', 'outlook.com', 'outlook.es', 'live.com', 'live.com.mx',
  'yahoo.com', 'yahoo.es', 'icloud.com', 'me.com', 'msn.com', 'aol.com', 'protonmail.com', 'proton.me'];
const lrCorreoValido = c => /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(c) && !LR_PERSONALES.includes(c.split('@')[1]);
const lrArea = id => (SC.areas || []).find(a => String(a.id) === String(id));
const lrAreaTxt = id => { const a = lrArea(id); return a ? `${a.icon || ''} ${a.name}`.trim() : `Área ${id}`; };
const lrEsc = s => (typeof VZ !== 'undefined' ? VZ.esc(s) : String(s ?? ''));
const lrModal = (t, h, w) => (typeof gdModal === 'function' ? gdModal(t, h, w) : pesvModal(t, h, w));
const lrCerrar = () => (typeof gdCerrar === 'function' ? gdCerrar() : closeModal('modal-pesv'));
window.lrCerrar = lrCerrar;

// RPC con el mensaje de error real de Supabase (sbFetch solo muestra el código)
async function lrRpc(fn, body) {
  if (typeof SB_SESSION !== 'undefined' && SB_SESSION && typeof asegurarSesion === 'function') await asegurarSesion();
  try {
    const r = await fetch(`${SB_URL}/rest/v1/rpc/${fn}`, { method: 'POST',
      headers: { apikey: SB_KEY, Authorization: `Bearer ${typeof tokenActual === 'function' ? tokenActual() : SB_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}) });
    const txt = await r.text(); let data = null; try { data = txt ? JSON.parse(txt) : null; } catch (e) { data = txt; }
    if (!r.ok) return { ok: false, error: (data && (data.message || data.hint)) || `Error ${r.status}` };
    return { ok: true, data };
  } catch (e) { return { ok: false, error: 'Sin conexión con la base de datos' }; }
}
window.lrRpc = lrRpc;

// ─── Carga ──────────────────────────────────────────────────
async function lrCargar() {
  if (!SC.user) return;
  const tareas = [];
  if (LR_GESTIONA() || SC.user.role === 'gerencia')
    tareas.push(sbFetch('lideres_reemplazos', 'GET', null, '?estado=eq.pendiente&select=*&order=created_at.asc').then(r => { LR.ok = r !== null; LR.pendientes = r || []; }));
  if (LR_GESTIONA())
    tareas.push(sbFetch('rpc/comite_lideres', 'POST', {}).then(r => { LR.lideres = Array.isArray(r) ? r : []; }));
  await Promise.all(tareas);
  SC.reemplazosLider = LR.pendientes;
}
window.lrCargar = lrCargar;

// Al iniciar sesión
async function lrAlIniciar() {
  if (!SC.user) return;
  LR.pendientes = []; LR.lideres = []; LR.ok = null;
  if (LR_PIDE_CORREO() && !SC.user.correoCorporativo && !sessionStorage.getItem('lr_correo_luego'))
    setTimeout(() => { if (SC.user && LR_PIDE_CORREO() && !SC.user.correoCorporativo) lrPedirCorreo(); }, 1200);
  if (typeof laAvisoEncargo === 'function') laAvisoEncargo();   // suplente encargado (lideres_area.js)
  if (LR_GESTIONA() || SC.user.role === 'gerencia') {
    await lrCargar();
    if (LR.pendientes.length && LR_GESTIONA()) showNotif(`👤 ${LR.pendientes.length} área(s) sin líder: elige el reemplazo en el Centro de Pendientes`, 'error');
    lrRefrescarPendientes();
  }
}
window.lrAlIniciar = lrAlIniciar;
function lrRefrescarPendientes() {
  const cp = document.getElementById('dash-pendientes');
  if (cp && SC.currentView === 'dashboard' && typeof renderCentroPendientes === 'function') renderCentroPendientes(cp);
}

// ═══════════════════════════════════════════════════════════════
// CORREO CORPORATIVO
// ═══════════════════════════════════════════════════════════════
function lrPedirCorreo(userId, nombre) {
  const paraOtro = !!userId && userId !== SC.user?.id;
  const sugerido = !paraOtro && typeof SB_SESSION !== 'undefined' ? String(SB_SESSION?.user?.email || '').toLowerCase() : '';
  lrModal(paraOtro ? `📧 Correo corporativo de ${nombre || 'líder'}` : '📧 Registra tu correo corporativo', `
    <div class="text-sm" style="margin-bottom:10px">${paraOtro
      ? 'Es el correo al que le llegarán las invitaciones del Comité de Líderes y de sus compromisos.'
      : 'Las reuniones del <b>Comité de Líderes</b> y tus compromisos se agendan en Google Calendar y la invitación llega a tu <b>correo corporativo</b>. Regístralo una sola vez.'}</div>
    <div class="form-group"><label class="form-label">Correo corporativo *</label>
      <input class="form-input" id="lr-correo" type="email" autocomplete="email" placeholder="nombre@specialcar.com.co" value="${lrEsc(lrCorreoValido(sugerido) ? sugerido : '')}"></div>
    <div class="text-xs text-muted" style="margin-bottom:12px">No se aceptan correos personales (gmail, hotmail, outlook, yahoo…).</div>
    <div id="lr-correo-err" class="text-xs" style="color:var(--red);margin-bottom:8px"></div>
    <div class="flex gap-3">
      <button class="btn btn-ghost" style="flex:1" onclick="${paraOtro ? 'lrCerrar()' : "sessionStorage.setItem('lr_correo_luego','1');lrCerrar()"}">${paraOtro ? 'Cancelar' : 'Recordarme después'}</button>
      <button class="btn btn-primary" style="flex:1" id="lr-correo-btn" onclick="lrGuardarCorreo(${paraOtro ? `'${userId}'` : ''})">Guardar</button></div>`, 520);
  setTimeout(() => document.getElementById('lr-correo')?.focus(), 100);
}
window.lrPedirCorreo = lrPedirCorreo;

async function lrGuardarCorreo(userId) {
  const correo = (document.getElementById('lr-correo')?.value || '').trim().toLowerCase();
  const err = document.getElementById('lr-correo-err');
  if (!lrCorreoValido(correo)) { if (err) err.textContent = 'Escribe un correo corporativo válido (no un correo personal).'; return; }
  const btn = document.getElementById('lr-correo-btn'); if (btn) btn.disabled = true;
  const r = await lrRpc('perfil_guardar_correo_corporativo', userId ? { p_correo: correo, p_user_id: userId } : { p_correo: correo });
  if (btn) btn.disabled = false;
  if (!r.ok) { if (err) err.textContent = r.error; return; }
  if (!userId || userId === SC.user?.id) { SC.user.correoCorporativo = correo; sessionStorage.removeItem('lr_correo_luego'); }
  const uid = userId || SC.user?.id;
  [LR.lideres, typeof CM !== 'undefined' ? CM.lideres : []].forEach(lista => { const l = lista.find(x => x.user_id === uid); if (l) { l.email = correo; l.correo_corporativo = true; } });
  showNotif('📧 Correo corporativo guardado');
  lrCerrar(); lrRefrescarPendientes();
  if (SC.currentView === 'lideres-area' && typeof renderLideresArea === 'function') renderLideresArea();
}
window.lrGuardarCorreo = lrGuardarCorreo;

// ═══════════════════════════════════════════════════════════════
// REEMPLAZO DEL LÍDER DE UN ÁREA
// ═══════════════════════════════════════════════════════════════
function lrElegir(id) {
  if (!LR_GESTIONA()) { showNotif('Solo RRHH o el Super Admin eligen líderes de área', 'error'); return; }
  const t = LR.pendientes.find(x => x.id === id);
  if (!t) { showNotif('Esta tarea ya no está pendiente', 'error'); return; }
  const otros = LR.lideres.filter(l => l.rol === 'lider_area' && (l.areas || [l.area_id]).map(String).includes(String(t.area_id)));
  const activos = SC.empleados.filter(e => (e.status || 'activo') === 'activo').sort((a, b) => a.name.localeCompare(b.name, 'es'));
  const delArea = activos.filter(e => String(e.areaId) === String(t.area_id)), otrosEmp = activos.filter(e => String(e.areaId) !== String(t.area_id));
  const opt = e => `<option value="${e.id}" data-txt="${lrEsc((e.name + ' ' + (e.cargo || '') + ' ' + (e.cedula || '')).toLowerCase())}">${lrEsc(e.name)}${e.cargo ? ' · ' + lrEsc(e.cargo) : ''}</option>`;
  lrModal(`👤 Elegir líder · ${lrAreaTxt(t.area_id)}`, `
    <div class="info-box" style="font-size:12px;margin-bottom:12px;border-left:3px solid var(--red)">
      <b>${lrEsc(t.lider_saliente_nombre || 'El líder anterior')}</b> dejó de ser líder (${lrEsc(t.motivo || 'inactivo')}) el ${t.created_at ? new Date(t.created_at).toLocaleDateString('es-CO') : ''}.
      ${otros.length ? `<br>El área aún tiene ${otros.length === 1 ? 'otro líder' : 'otros líderes'}: <b>${otros.map(o => lrEsc(o.nombre)).join(', ')}</b>.` : '<br>El área quedó <b>sin líder</b>.'}</div>
    <div class="form-group"><label class="form-label">Nuevo líder *</label>
      <input class="form-input mb-2" placeholder="🔍 Buscar por nombre, cargo o cédula…" oninput="lrFiltrarOpciones(this.value)">
      <select class="form-select" id="lr-emp" size="8" style="height:auto">
        ${delArea.length ? `<optgroup label="Del área">${delArea.map(opt).join('')}</optgroup>` : ''}
        <optgroup label="Otras áreas">${otrosEmp.map(opt).join('')}</optgroup>
      </select></div>
    <div class="form-group"><label class="form-label">Correo corporativo del nuevo líder *</label>
      <input class="form-input" id="lr-emp-correo" type="email" placeholder="nombre@specialcar.com.co">
      <div class="text-xs text-muted" style="margin-top:4px">Para las invitaciones del Comité de Líderes.</div></div>
    <div id="lr-err" class="text-xs" style="color:var(--red);margin-bottom:8px"></div>
    <div class="flex gap-2" style="flex-wrap:wrap">
      <button class="btn btn-ghost btn-sm" onclick="lrDescartar('${t.id}')">No requiere reemplazo</button>
      <span style="flex:1"></span>
      <button class="btn btn-ghost" onclick="lrCerrar()">Más tarde</button>
      <button class="btn btn-primary" id="lr-btn" onclick="lrAsignar('${t.id}')">👤 Asignar como líder</button></div>
    <div class="text-xs text-muted" style="margin-top:10px">Si la persona aún no tiene cuenta de acceso, créala desde su ficha de empleado con el botón «🔑 Crear cuenta de acceso»: la tarea queda pendiente hasta que se asigne el líder.</div>`, 640);
}
window.lrElegir = lrElegir;
function lrFiltrarOpciones(q) { q = q.toLowerCase(); document.querySelectorAll('#lr-emp option').forEach(o => { o.hidden = !o.dataset.txt.includes(q); }); }
window.lrFiltrarOpciones = lrFiltrarOpciones;

async function lrAsignar(id) {
  const empId = document.getElementById('lr-emp')?.value, correo = (document.getElementById('lr-emp-correo')?.value || '').trim().toLowerCase();
  const err = document.getElementById('lr-err'), set = m => { if (err) err.innerHTML = m; };
  if (!empId) { set('Elige a la persona que será el nuevo líder.'); return; }
  if (!lrCorreoValido(correo)) { set('Escribe el correo corporativo del nuevo líder (no un correo personal).'); return; }
  const btn = document.getElementById('lr-btn'); if (btn) btn.disabled = true;
  const r = await lrRpc('asignar_lider_reemplazo', { p_reemplazo: id, p_emp_id: empId, p_correo: correo });
  if (btn) btn.disabled = false;
  if (!r.ok) {
    const sinCuenta = /SIN_CUENTA/.test(r.error);
    set(lrEsc(r.error.replace('SIN_CUENTA: ', '')) + (sinCuenta ? `<br><button class="btn btn-ghost btn-sm mt-2" onclick="lrCerrar();pendIr('empleados','${empId}','info')">Abrir la ficha del empleado →</button>` : ''));
    return;
  }
  const t = LR.pendientes.find(x => x.id === id);
  LR.pendientes = LR.pendientes.filter(x => x.id !== id); SC.reemplazosLider = LR.pendientes;
  if (typeof registrarAuditoria === 'function') registrarAuditoria('asignar_lider', 'area', t?.area_id || '', `${r.data} · ${correo}`);
  showNotif(`👤 ${r.data} quedó como líder de ${lrAreaTxt(t?.area_id)}. Debe cerrar sesión y volver a entrar.`);
  lrCerrar(); lrRefrescarPendientes();
  if (typeof CM !== 'undefined') CM.ok = null;   // recargar los líderes del comité
}
window.lrAsignar = lrAsignar;

function lrDescartar(id) {
  const t = LR.pendientes.find(x => x.id === id); if (!t) return;
  lrModal('No requiere reemplazo', `<div class="text-sm" style="margin-bottom:8px">${lrAreaTxt(t.area_id)}</div>
    <div class="form-group"><label class="form-label">¿Por qué no se requiere un nuevo líder? *</label>
      <textarea class="form-textarea" id="lr-nota" rows="3" placeholder="Ej.: el área ya tiene otro líder, se fusionó con otra área…"></textarea></div>
    <div id="lr-err" class="text-xs" style="color:var(--red);margin-bottom:8px"></div>
    <div class="flex gap-3"><button class="btn btn-ghost" style="flex:1" onclick="lrElegir('${id}')">Volver</button>
      <button class="btn btn-primary" style="flex:1" onclick="lrConfirmarDescarte('${id}')">Cerrar tarea</button></div>`, 520);
}
async function lrConfirmarDescarte(id) {
  const nota = (document.getElementById('lr-nota')?.value || '').trim();
  if (!nota) { document.getElementById('lr-err').textContent = 'Escribe el motivo.'; return; }
  const r = await lrRpc('descartar_reemplazo_lider', { p_reemplazo: id, p_nota: nota });
  if (!r.ok) { document.getElementById('lr-err').textContent = r.error; return; }
  LR.pendientes = LR.pendientes.filter(x => x.id !== id); SC.reemplazosLider = LR.pendientes;
  showNotif('Tarea cerrada'); lrCerrar(); lrRefrescarPendientes();
}
window.lrDescartar = lrDescartar; window.lrConfirmarDescarte = lrConfirmarDescarte;

// ═══════════════════════════════════════════════════════════════
// INTEGRACIONES
// ═══════════════════════════════════════════════════════════════
// Centro de Pendientes del Dashboard
(function envolverPendientes() {
  if (typeof window.construirPendientes !== 'function' || window.construirPendientes.__lr) return;
  const original = window.construirPendientes;
  const envuelto = function () {
    const G = original.apply(this, arguments) || [];
    if (!LR_GESTIONA() && SC.user?.role !== 'gerencia') return G;
    const actuar = LR_GESTIONA();
    const dias = f => f ? Math.max(0, Math.floor((Date.now() - new Date(f)) / 864e5)) : null;
    const items = LR.pendientes.map(t => ({
      empId: null, titulo: lrAreaTxt(t.area_id),
      sub: `Sin líder desde ${t.created_at ? new Date(t.created_at).toLocaleDateString('es-CO') : '—'}`,
      extra: `${t.lider_saliente_nombre || 'Líder anterior'} · ${t.motivo || 'inactivo'}`, dias: dias(t.created_at),
      acciones: actuar ? `<button class="btn btn-primary btn-sm" onclick="lrElegir('${t.id}')">👤 Elegir líder</button>` : '',
    }));
    if (items.length) G.unshift({ key: 'lideres', icon: '👤', label: 'Áreas sin líder · elegir reemplazo', color: 'var(--red)', view: 'dashboard',
      nota: 'El líder anterior se retiró o su cuenta fue desactivada. La tarea sigue pendiente hasta asignar el nuevo líder.', items });
    if (actuar) {
      const sinCorreo = LR.lideres.filter(l => l.correo_corporativo === false).map(l => ({
        empId: null, titulo: l.nombre, sub: l.rol === 'gerencia' ? 'Gerencia' : l.rol === 'lider_rrhh' ? 'Líder RRHH' : `Líder · ${(l.areas && l.areas.length ? l.areas : [l.area_id]).map(lrAreaTxt).join(', ')}`,
        extra: `Hoy se invita a ${l.email}`, dias: null,
        acciones: `<button class="btn btn-ghost btn-sm" onclick="lrPedirCorreo('${l.user_id}', ${lrEsc(JSON.stringify(l.nombre))})">📧 Registrar</button>`,
      }));
      if (sinCorreo.length) G.push({ key: 'correo_lider', icon: '📧', label: 'Líderes sin correo corporativo', color: 'var(--amber)', view: 'delegaciones',
        nota: 'Se les pide al iniciar sesión; también puedes registrarlo por ellos.', items: sinCorreo });
    }
    return G;
  };
  envuelto.__lr = true;
  window.construirPendientes = envuelto;
})();

// Gestión de usuarios: aviso de áreas pendientes de líder
(function envolverUserMgmt() {
  if (typeof window.openUserMgmt !== 'function' || window.openUserMgmt.__lr) return;
  const original = window.openUserMgmt;
  const envuelto = function () {
    const r = original.apply(this, arguments);
    const cont = document.getElementById('user-mgmt-list');
    if (cont && LR_GESTIONA()) cont.insertAdjacentHTML('afterbegin', `<div class="info-box mb-3" style="font-size:12px;display:flex;gap:8px;align-items:center"><span style="flex:1">Los líderes titulares y sus suplentes se gestionan en el módulo <b>👥 Líderes por área</b>.</span><button class="btn btn-primary btn-sm" onclick="closeModal('modal-user-mgmt');showView('lideres-area')">Abrir módulo</button></div>`);
    if (cont && LR_GESTIONA() && LR.pendientes.length) {
      cont.insertAdjacentHTML('afterbegin', `<div class="glass-card p-3 mb-3" style="border-left:4px solid var(--red)">
        <div style="font-weight:700;color:var(--navy);margin-bottom:6px">👤 Áreas sin líder (${LR.pendientes.length})</div>
        ${LR.pendientes.map(t => `<div style="display:flex;gap:8px;align-items:center;font-size:12px;padding:4px 0">
          <span style="flex:1"><b>${lrAreaTxt(t.area_id)}</b> · antes: ${lrEsc(t.lider_saliente_nombre || '—')} (${lrEsc(t.motivo || '')})</span>
          <button class="btn btn-primary btn-sm" onclick="closeModal('modal-user-mgmt');lrElegir('${t.id}')">Elegir líder</button></div>`).join('')}</div>`);
    }
    return r;
  };
  envuelto.__lr = true;
  window.openUserMgmt = envuelto;
})();
window.LR = LR;
