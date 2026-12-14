// ═══════════════════════════════════════════════════════════════
// SPECIAL RRHH · VACANTES Y CANDIDATOS
//   · Vista "Vacantes" (antes una ventana sobre Candidatos que dejaba
//     la pantalla en blanco): vacantes compartidas en Supabase con
//     estado Abierta / Cerrada / Archivada, cupos, candidatos por etapa.
//   · Cada candidato se asocia a una vacante; sin vacante queda
//     archivado. La evaluación se hace frente a la vacante y se guarda.
//   · Al completar los cupos (candidatos contratados) la vacante se
//     cierra y sus demás candidatos quedan archivados.
// Base de datos: supabase_vacantes.sql
// ═══════════════════════════════════════════════════════════════

const VC = { ok: null, filtro: 'abierta', q: '', fVac: '' };
const VC_EST = {
  abierta:   { t: 'Abierta',   c: 'green', icon: '🟢' },
  cerrada:   { t: 'Cerrada',   c: 'red',   icon: '🔴' },
  archivada: { t: 'Archivada', c: 'slate', icon: '🗄' },
};
const VC_EN_PROCESO = ['pendiente', 'evaluacion', 'apto', 'no_apto'];
const vcEsc = s => VZ.esc(s ?? '');
const vcPuedeEditar = () => typeof can === 'function' && can('write') && !['lider_area', 'gerencia'].includes(SC.user?.role);
const vcArea = id => SC.areas.find(a => String(a.id) === String(id));
const vcEmpresa = id => SC.empresas.find(e => String(e.id) === String(id));
const vcHoy = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const vcFecha = f => f ? new Date(String(f).slice(0, 10) + 'T12:00:00').toLocaleDateString('es-CO', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
const vcGet = id => id ? SC.vacantes.find(v => v.id === id) : null;
const vcNombre = v => v ? `${v.cargo} · ${vcArea(v.areaId)?.name || 'Sin área'}` : '';

// ─── Modelo ─────────────────────────────────────────────────
function dbToVacante(r) {
  return { id: r.id, areaId: r.area_id, cargo: r.cargo || '', empresaId: r.empresa_id || '', total: r.total || 1,
    descripcion: r.descripcion || '', requisitos: r.requisitos || '', salario: r.salario || '', modalidad: r.modalidad || '',
    estado: r.estado || 'abierta', fechaApertura: r.fecha_apertura || '', fechaLimite: r.fecha_limite || '', fechaCierre: r.fecha_cierre || '',
    motivoCierre: r.motivo_cierre || '', creadoPor: r.creado_por || '', activa: (r.estado || 'abierta') === 'abierta' };
}
function vacToDb(v) {
  return { id: v.id, area_id: v.areaId ? parseInt(v.areaId) : null, cargo: v.cargo, empresa_id: v.empresaId || null, total: parseInt(v.total) || 1,
    descripcion: v.descripcion || '', requisitos: v.requisitos || '', salario: v.salario || '', modalidad: v.modalidad || '',
    estado: v.estado, fecha_apertura: v.fechaApertura || vcHoy(), fecha_limite: v.fechaLimite || null, fecha_cierre: v.fechaCierre || null,
    motivo_cierre: v.motivoCierre || '', creado_por: v.creadoPor || SC.user?.name || '', actualizado_por: SC.user?.name || '' };
}
// Formato anterior (localStorage): { activa, fechaApertura: '4/12/2026' }
function vcDeLocal(v) {
  const iso = s => { const m = String(s || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : (/^\d{4}-\d{2}-\d{2}/.test(s || '') ? String(s).slice(0, 10) : ''); };
  const estado = v.estado || (v.activa === false ? 'cerrada' : 'abierta');
  return { id: v.id, areaId: v.areaId, cargo: v.cargo, empresaId: v.empresaId || '', total: v.total || 1, descripcion: v.descripcion || '', requisitos: '',
    salario: '', modalidad: '', estado, fechaApertura: iso(v.fechaApertura) || vcHoy(), fechaLimite: '', fechaCierre: iso(v.fechaCierre),
    motivoCierre: '', creadoPor: '', activa: estado === 'abierta' };
}

// Carga desde Supabase (y sube las vacantes que solo estaban en este navegador)
async function vcCargar() {
  const r = await sbFetch('vacantes', 'GET', null, '?select=*&order=created_at.desc');
  let local = [];
  try { local = JSON.parse(localStorage.getItem('sc_vacantes') || '[]') || []; } catch (e) {}
  if (r === null) { VC.ok = false; SC.vacantes = local.map(vcDeLocal); return; }
  VC.ok = true;
  SC.vacantes = r.map(dbToVacante);
  const pendientes = local.filter(l => l && l.id && !SC.vacantes.some(v => v.id === l.id)).map(vcDeLocal);
  if (pendientes.length && vcPuedeEditar()) {
    const res = await sbFetch('vacantes', 'POST', pendientes.map(vacToDb), '', { Prefer: 'resolution=merge-duplicates,return=minimal' });
    if (res !== null) { SC.vacantes = [...pendientes, ...SC.vacantes]; try { localStorage.removeItem('sc_vacantes'); } catch (e) {} }
  } else if (!pendientes.length && local.length) { try { localStorage.removeItem('sc_vacantes'); } catch (e) {} }
}
window.vcCargar = vcCargar;
async function vcGuardar(v) {
  if (!VC.ok) { showNotif('Ejecuta supabase_vacantes.sql para guardar vacantes en la base de datos', 'error'); return false; }
  const r = await sbFetch('vacantes', 'POST', vacToDb(v), '', { Prefer: 'resolution=merge-duplicates,return=minimal' });
  return r !== null;
}

// Conteos de candidatos por vacante
function vcCands(v) { return SC.candidatos.filter(c => c.vacanteId === v.id); }
function vcContratados(v) { return vcCands(v).filter(c => c.status === 'contratado').length; }
function vcResumen(v) {
  const cs = vcCands(v), por = k => cs.filter(c => c.status === k).length;
  const ev = cs.filter(c => c.score != null);
  return { total: cs.length, pendiente: por('pendiente'), evaluacion: por('evaluacion'), apto: por('apto'), no_apto: por('no_apto'),
    contratado: por('contratado'), archivado: por('archivado'), enProceso: cs.filter(c => VC_EN_PROCESO.includes(c.status)).length,
    score: ev.length ? Math.round(ev.reduce((s, c) => s + c.score, 0) / ev.length) : null };
}

// ═══════════════════════════════════════════════════════════════
// VISTA VACANTES
// ═══════════════════════════════════════════════════════════════
function vcFiltradas() {
  const q = VC.q.toLowerCase();
  return SC.vacantes.filter(v => (VC.filtro === 'todas' || v.estado === VC.filtro)
    && (!q || `${v.cargo} ${vcArea(v.areaId)?.name || ''} ${vcEmpresa(v.empresaId)?.name || ''}`.toLowerCase().includes(q)));
}
async function renderVacantes(sinRecargar) {
  const root = document.getElementById('vacantes-root'); if (!root) return;
  if (!sinRecargar || VC.ok === null) { root.innerHTML = '<div class="vz-empty">Cargando vacantes…</div>'; await vcCargar(); }
  const V = SC.vacantes, ed = vcPuedeEditar();
  const ab = V.filter(v => v.estado === 'abierta');
  const cuposLibres = ab.reduce((s, v) => s + Math.max(0, v.total - vcContratados(v)), 0);
  const enProceso = ab.reduce((s, v) => s + vcResumen(v).enProceso, 0);
  const sinVac = SC.candidatos.filter(c => !c.vacanteId && c.status !== 'contratado').length;
  const kpis = [
    VZ.kpi({ label: 'Vacantes abiertas', value: VZ.num(ab.length), icon: '🟢', tone: 'green', onclick: "vcFiltrar('abierta')" }),
    VZ.kpi({ label: 'Cupos por cubrir', value: VZ.num(cuposLibres), icon: '🪑', tone: 'navy', sub: 'en vacantes abiertas' }),
    VZ.kpi({ label: 'Candidatos en proceso', value: VZ.num(enProceso), icon: '👥', tone: 'blue', sub: 'pendientes, evaluación, aptos' }),
    VZ.kpi({ label: 'Cerradas', value: VZ.num(V.filter(v => v.estado === 'cerrada').length), icon: '🔴', tone: 'red', onclick: "vcFiltrar('cerrada')" }),
    VZ.kpi({ label: 'Archivadas', value: VZ.num(V.filter(v => v.estado === 'archivada').length), icon: '🗄', tone: 'slate', onclick: "vcFiltrar('archivada')" }),
    VZ.kpi({ label: 'Candidatos sin vacante', value: VZ.num(sinVac), icon: '⚠️', tone: sinVac ? 'amber' : 'green', sub: 'quedan archivados' }),
  ].join('');
  root.innerHTML = `
    <div class="vz-head">
      <h2>Vacantes<small>Cada candidato se asocia a una vacante · al completar los cupos la vacante se cierra sola</small></h2>
      <div class="vz-head-actions">
        <input class="form-input search-input" style="width:200px" placeholder="🔍 Buscar cargo o área…" value="${vcEsc(VC.q)}" oninput="VC.q=this.value;vcPintarLista()">
        <button class="btn btn-ghost btn-sm" onclick="vcCSV()">⬇️ CSV</button>
        ${ed ? '<button class="btn btn-primary btn-sm" onclick="vcForm()">+ Nueva vacante</button>' : ''}
      </div>
    </div>
    ${VC.ok === false ? '<div class="info-box mb-3" style="border-left:3px solid var(--amber);font-size:12px">⚙️ Las vacantes aún no se guardan en la base de datos: ejecuta <code>supabase_vacantes.sql</code> en Supabase.</div>' : ''}
    <div class="vz-kpis">${kpis}</div>
    <div style="margin-bottom:12px">${VZ.toggle(VC.filtro, [{ k: 'abierta', t: `🟢 Abiertas (${ab.length})` }, { k: 'cerrada', t: '🔴 Cerradas' }, { k: 'archivada', t: '🗄 Archivadas' }, { k: 'todas', t: 'Todas' }], 'vcFiltrar')}</div>
    <div id="vc-lista">${vcHtmlLista(vcFiltradas())}</div>`;
}
window.renderVacantes = renderVacantes;
function vcPintarLista() { const el = document.getElementById('vc-lista'); if (el) el.innerHTML = vcHtmlLista(vcFiltradas()); }
window.vcPintarLista = vcPintarLista;
function vcFiltrar(k) { VC.filtro = k; renderVacantes(true); }
window.vcFiltrar = vcFiltrar;

function vcHtmlLista(lista) {
  if (!lista.length) return VZ.empty(VC.filtro === 'abierta'
    ? (vcPuedeEditar() ? 'No hay vacantes abiertas. Usa “+ Nueva vacante”.' : 'No hay vacantes abiertas.')
    : 'No hay vacantes en este estado.');
  return `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(340px,1fr));gap:14px">${lista.map(vcTarjeta).join('')}</div>`;
}

function vcTarjeta(v) {
  const e = VC_EST[v.estado] || VC_EST.abierta, area = vcArea(v.areaId), emp = vcEmpresa(v.empresaId), r = vcResumen(v), ed = vcPuedeEditar();
  const pct = Math.min(100, Math.round(r.contratado / v.total * 100));
  const vencida = v.estado === 'abierta' && v.fechaLimite && v.fechaLimite < vcHoy();
  const etapa = (n, t, c) => `<div style="flex:1;text-align:center;padding:4px 2px;border-radius:6px;background:${c}14"><div style="font-weight:800;color:${c}">${n}</div><div style="font-size:10px;color:#64748b">${t}</div></div>`;
  const colores = { green: '#16a34a', red: '#dc2626', slate: '#64748b' };
  return `<div class="glass-card" style="padding:14px 16px;border-left:4px solid ${colores[e.c]};${v.estado === 'archivada' ? 'opacity:.8' : ''}">
    <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start">
      <div style="min-width:0"><div style="font-weight:700;font-size:15px;color:var(--navy)">${vcEsc(v.cargo)}</div>
        <div class="text-xs text-muted">${vcEsc(area ? `${area.icon || ''} ${escH(area.name)}` : 'Sin área')}${emp ? ' · ' + vcEsc(emp.name) : ' · Cualquier empresa del grupo'}</div></div>
      <span class="vz-chip c-${e.c}">${e.icon} ${e.t}</span></div>
    <div style="display:flex;justify-content:space-between;font-size:12px;margin:10px 0 4px"><span><b>${r.contratado}</b> de <b>${v.total}</b> cupo(s) cubiertos</span><span class="text-muted">${pct}%</span></div>
    ${VZ.progress(pct, pct >= 100 ? '#16a34a' : '#2563eb')}
    <div style="display:flex;gap:4px;margin:10px 0">
      ${etapa(r.pendiente, 'Pendientes', '#64748b')}${etapa(r.evaluacion, 'Evaluación', '#f59e0b')}${etapa(r.apto, 'Aptos', '#16a34a')}
      ${etapa(r.no_apto, 'No aptos', '#dc2626')}${etapa(r.contratado, 'Contratados', '#2563eb')}</div>
    <div class="text-xs text-muted" style="line-height:1.6">
      Abierta: ${vcFecha(v.fechaApertura)}${v.fechaLimite ? ` · Límite: <span style="${vencida ? 'color:#dc2626;font-weight:700' : ''}">${vcFecha(v.fechaLimite)}${vencida ? ' (vencida)' : ''}</span>` : ''}
      ${v.estado !== 'abierta' ? `<br>${e.t}: ${vcFecha(v.fechaCierre)}${v.motivoCierre ? ' · ' + vcEsc(v.motivoCierre) : ''}` : ''}
      ${r.score != null ? `<br>Compatibilidad promedio: <b>${r.score}%</b>` : ''}${r.archivado ? ` · ${r.archivado} archivado(s)` : ''}
      ${v.salario || v.modalidad ? `<br>${vcEsc([v.salario, v.modalidad].filter(Boolean).join(' · '))}` : ''}</div>
    ${v.requisitos ? `<div class="text-xs" style="margin-top:6px;white-space:pre-wrap;background:#f8fafd;border-radius:6px;padding:6px 8px;max-height:80px;overflow:auto"><b>Requisitos:</b> ${vcEsc(v.requisitos)}</div>` : ''}
    <div class="flex gap-2" style="margin-top:10px;flex-wrap:wrap">
      <button class="btn btn-ghost btn-sm" onclick="vcVerCandidatos('${v.id}')">👥 Candidatos (${r.total})</button>
      ${ed && v.estado === 'abierta' ? `<button class="btn btn-ghost btn-sm" onclick="vcNuevoCandidato('${v.id}')">+ Candidato</button>` : ''}
      ${ed ? `<button class="btn btn-ghost btn-sm" onclick="vcForm('${v.id}')">✏️ Editar</button>` : ''}
      ${ed && v.estado === 'abierta' ? `<button class="btn btn-ghost btn-sm" onclick="vcCambiarEstado('${v.id}','cerrada')">🔴 Cerrar</button>` : ''}
      ${ed && v.estado !== 'abierta' ? `<button class="btn btn-ghost btn-sm" onclick="vcCambiarEstado('${v.id}','abierta')">🟢 Reabrir</button>` : ''}
      ${ed && v.estado !== 'archivada' ? `<button class="btn btn-ghost btn-sm" onclick="vcCambiarEstado('${v.id}','archivada')">🗄 Archivar</button>` : ''}
    </div></div>`;
}

// ─── Crear / editar ─────────────────────────────────────────
function vcForm(id) {
  if (!vcPuedeEditar()) { showNotif('Solo RRHH crea y edita vacantes', 'error'); return; }
  const v = id ? vcGet(id) : null;
  gdModal(v ? `✏️ Editar vacante · ${v.cargo}` : '📋 Nueva vacante', `
    <div class="form-row">
      <div class="form-group"><label class="form-label">Área *</label><select class="form-select" id="vc-area" onchange="vcCargos()">
        <option value="">Seleccionar área…</option>${SC.areas.map(a => `<option value="${a.id}" ${v && String(v.areaId) === String(a.id) ? 'selected' : ''}>${vcEsc(a.icon || '')} ${vcEsc(a.name)}</option>`).join('')}</select></div>
      <div class="form-group"><label class="form-label">Cargo *</label><select class="form-select" id="vc-cargo" onchange="document.getElementById('vc-cargo-otro').style.display=this.value==='__otro'?'':'none'"></select>
        <input class="form-input mt-2" id="vc-cargo-otro" placeholder="Escribe el cargo" style="display:none"></div></div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Cupos *</label><input type="number" min="1" class="form-input" id="vc-total" value="${v ? v.total : 1}"></div>
      <div class="form-group"><label class="form-label">Empresa contratante</label><select class="form-select" id="vc-empresa"><option value="">Cualquier empresa del grupo</option>
        ${SC.empresas.map(e => `<option value="${e.id}" ${v && String(v.empresaId) === String(e.id) ? 'selected' : ''}>${vcEsc(e.name)}</option>`).join('')}</select></div>
      <div class="form-group"><label class="form-label">Fecha límite</label><input type="date" class="form-input" id="vc-limite" value="${v?.fechaLimite || ''}"></div></div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Salario / rango</label><input class="form-input" id="vc-salario" value="${vcEsc(v?.salario || '')}" placeholder="Ej.: $1.800.000 + prestaciones"></div>
      <div class="form-group"><label class="form-label">Modalidad / horario</label><input class="form-input" id="vc-modalidad" value="${vcEsc(v?.modalidad || '')}" placeholder="Ej.: Presencial · turnos rotativos"></div></div>
    <div class="form-group"><label class="form-label">Requisitos del perfil</label><textarea class="form-textarea" id="vc-req" rows="3" placeholder="Formación, experiencia, licencias, competencias…">${vcEsc(v?.requisitos || '')}</textarea></div>
    <div class="form-group"><label class="form-label">Descripción</label><textarea class="form-textarea" id="vc-desc" rows="2">${vcEsc(v?.descripcion || '')}</textarea></div>
    <div class="flex gap-3"><button class="btn btn-ghost" style="flex:1" onclick="gdCerrar()">Cancelar</button>
      <button class="btn btn-primary" style="flex:1" id="vc-btn" onclick="vcGuardarForm(${v ? `'${v.id}'` : ''})">${v ? 'Guardar cambios' : '📋 Crear vacante'}</button></div>`, 680);
  vcCargos(v?.cargo);
}
window.vcForm = vcForm;
function vcCargos(actual) {
  const area = vcArea(document.getElementById('vc-area')?.value), sel = document.getElementById('vc-cargo'), otro = document.getElementById('vc-cargo-otro');
  if (!sel) return;
  const pos = area?.positions || [];
  sel.innerHTML = `<option value="">Seleccionar cargo…</option>${pos.map(p => `<option value="${vcEsc(p)}">${vcEsc(p)}</option>`).join('')}<option value="__otro">Otro cargo…</option>`;
  if (actual) { if (pos.includes(actual)) sel.value = actual; else { sel.value = '__otro'; otro.value = actual; } }
  otro.style.display = sel.value === '__otro' ? '' : 'none';
}
window.vcCargos = vcCargos;

async function vcGuardarForm(id) {
  const areaId = document.getElementById('vc-area').value, selC = document.getElementById('vc-cargo').value;
  const cargo = (selC === '__otro' ? document.getElementById('vc-cargo-otro').value : selC).trim();
  const total = parseInt(document.getElementById('vc-total').value);
  if (!areaId || !cargo || !(total >= 1)) { showNotif('Completa área, cargo y número de cupos', 'error'); return; }
  const dup = SC.vacantes.find(x => x.id !== id && x.estado === 'abierta' && x.cargo === cargo && String(x.areaId) === String(areaId));
  if (dup) { showNotif(`Ya hay una vacante abierta para "${cargo}" en esa área: edítala o ciérrala primero`, 'error'); return; }
  const prev = id ? vcGet(id) : null;
  const v = { ...(prev || { id: 'vac' + Date.now(), estado: 'abierta', fechaApertura: vcHoy(), creadoPor: SC.user?.name || '' }),
    areaId: parseInt(areaId), cargo, total, empresaId: document.getElementById('vc-empresa').value,
    fechaLimite: document.getElementById('vc-limite').value, salario: document.getElementById('vc-salario').value.trim(),
    modalidad: document.getElementById('vc-modalidad').value.trim(), requisitos: document.getElementById('vc-req').value.trim(),
    descripcion: document.getElementById('vc-desc').value.trim() };
  v.activa = v.estado === 'abierta';
  const btn = document.getElementById('vc-btn'); if (btn) btn.disabled = true;
  const ok = await vcGuardar(v);
  if (btn) btn.disabled = false;
  if (!ok) return;
  if (prev) Object.assign(prev, v); else SC.vacantes.unshift(v);
  // Los candidatos de la vacante siguen el cargo/área de la vacante
  if (prev) vcCands(v).forEach(c => { if (c.cargo !== v.cargo || String(c.areaId) !== String(v.areaId)) { c.cargo = v.cargo; c.areaId = v.areaId; sbSaveCand(c); } });
  if (typeof registrarAuditoria === 'function') registrarAuditoria(prev ? 'editar' : 'crear', 'vacante', v.id, `${v.cargo} · ${v.total} cupo(s)`);
  showNotif(prev ? `Vacante "${cargo}" actualizada ✅` : `Vacante "${cargo}" creada · ${total} cupo(s) ✅`);
  gdCerrar();
  if (!prev) VC.filtro = 'abierta';
  if (SC.currentView === 'vacantes') renderVacantes(true);
  verificarCupoVacante(v.id);
}
window.vcGuardarForm = vcGuardarForm;

// ─── Cerrar · reabrir · archivar ────────────────────────────
async function vcCambiarEstado(id, estado, motivoAuto) {
  const v = vcGet(id); if (!v) return false;
  let motivo = motivoAuto || '';
  if (!motivoAuto) {
    if (estado === 'cerrada') { motivo = prompt(`¿Por qué se cierra la vacante "${v.cargo}"?\nSus candidatos en proceso quedarán archivados.`, 'Proceso finalizado'); if (motivo === null) return false; }
    else if (estado === 'archivada') { if (!confirm(`¿Archivar la vacante "${v.cargo}"?\nSus candidatos en proceso quedarán archivados.`)) return false; motivo = 'Archivada'; }
    else if (!confirm(`¿Reabrir la vacante "${v.cargo}"?`)) return false;
  }
  const antes = v.estado;
  const nv = { ...v, estado, motivoCierre: estado === 'abierta' ? '' : motivo, fechaCierre: estado === 'abierta' ? '' : (v.fechaCierre && antes !== 'abierta' ? v.fechaCierre : vcHoy()) };
  nv.activa = estado === 'abierta';
  if (!await vcGuardar(nv)) return false;
  Object.assign(v, nv);
  if (antes === 'abierta' && estado !== 'abierta')   // mismo efecto que el trigger de Supabase
    vcCands(v).forEach(c => { if (VC_EN_PROCESO.includes(c.status)) { c.status = 'archivado'; c.motivoArchivo = `Vacante ${estado}${motivo ? ' · ' + motivo : ''}`; } });
  if (typeof registrarAuditoria === 'function') registrarAuditoria('estado_vacante', 'vacante', id, `${antes} → ${estado}`);
  if (!motivoAuto) showNotif({ abierta: '🟢 Vacante reabierta', cerrada: '🔴 Vacante cerrada', archivada: '🗄 Vacante archivada' }[estado]);
  if (SC.currentView === 'vacantes') renderVacantes(true);
  if (SC.currentView === 'candidatos') renderCandidatos();
  return true;
}
window.vcCambiarEstado = vcCambiarEstado;

// Al contratar: si se llenaron los cupos, se cierra la vacante (y se archivan los demás)
async function verificarCupoVacante(vacanteId) {
  const v = vcGet(vacanteId); if (!v || v.estado !== 'abierta') return;
  const n = vcContratados(v);
  if (n >= v.total) {
    const archivables = vcCands(v).filter(c => VC_EN_PROCESO.includes(c.status)).length;
    if (await vcCambiarEstado(v.id, 'cerrada', 'Cupo completo'))
      showNotif(`✅ Cupo completo para "${v.cargo}" (${n}/${v.total}). Vacante cerrada${archivables ? ` y ${archivables} candidato(s) archivados` : ''}.`);
  }
}
window.verificarCupoVacante = verificarCupoVacante;

function vcVerCandidatos(id) { VC.fVac = id; const chk = document.getElementById('cand-mostrar-archivados'); if (chk) chk.checked = vcGet(id)?.estado !== 'abierta'; showView('candidatos'); }
function vcNuevoCandidato(id) { VC.fVac = id; showView('candidatos'); vcAbrirNuevoCand(id); }
window.vcVerCandidatos = vcVerCandidatos; window.vcNuevoCandidato = vcNuevoCandidato;

function vcCSV() {
  const q = s => `"${String(s ?? '').replace(/"/g, '""')}"`;
  const filas = [['Cargo', 'Área', 'Empresa', 'Estado', 'Cupos', 'Contratados', 'Pendientes', 'En evaluación', 'Aptos', 'No aptos', 'Archivados', 'Apertura', 'Límite', 'Cierre', 'Motivo cierre', 'Requisitos'].map(q).join(';'),
    ...SC.vacantes.map(v => { const r = vcResumen(v);
      return [v.cargo, vcArea(v.areaId)?.name, vcEmpresa(v.empresaId)?.name || 'Grupo', VC_EST[v.estado]?.t, v.total, r.contratado, r.pendiente, r.evaluacion, r.apto, r.no_apto, r.archivado,
        v.fechaApertura, v.fechaLimite, v.fechaCierre, v.motivoCierre, v.requisitos].map(q).join(';'); })];
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + filas.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  a.download = `Vacantes_${vcHoy()}.csv`; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
window.vcCSV = vcCSV;

// ═══════════════════════════════════════════════════════════════
// CANDIDATOS ASOCIADOS A VACANTES
// ═══════════════════════════════════════════════════════════════
window.dbToCand = function (r) {
  const c = { id: r.id, name: r.name || '', email: r.email || '', phone: r.phone || '',
    areaId: r.area_id, cargo: r.cargo || '', empresaId: r.empresa_id || '',
    status: r.status || 'pendiente', exp: r.exp || '', score: r.score ?? null, notes: r.notes || '', date: r.fecha || '',
    vacanteId: r.vacante_id || '', evaluation: r.evaluacion || null, cvName: r.cv_name || null, cvData: null,
    motivoArchivo: r.motivo_archivo || '', evaluadoPor: r.evaluado_por || '', evaluadoAt: r.evaluado_at || '' };
  vcAplicarRegla(c);   // sin vacante → se muestra archivado (Supabase aplica la misma regla)
  return c;
};
// Regla: sin vacante → archivado (igual que el trigger de Supabase)
function vcAplicarRegla(c) {
  if (!c.vacanteId && !['archivado', 'contratado'].includes(c.status)) { c.status = 'archivado'; c.motivoArchivo = 'Sin vacante asociada'; }
  if (c.status !== 'archivado') c.motivoArchivo = '';
}
window.sbSaveCand = async function (c) {
  if (typeof SB_OK !== 'undefined' && !SB_OK) return;
  vcAplicarRegla(c);
  const row = { id: c.id, name: c.name, email: c.email || '', phone: c.phone || '', area_id: c.areaId || null, cargo: c.cargo || '',
    empresa_id: c.empresaId || null, status: c.status || 'pendiente', exp: c.exp || '', score: c.score ?? null, notes: c.notes || '', fecha: c.date || '' };
  if (VC.ok !== false) Object.assign(row, { vacante_id: c.vacanteId || null, evaluacion: c.evaluation || null, cv_name: c.cvName || null,
    motivo_archivo: c.motivoArchivo || '', evaluado_por: c.evaluadoPor || null, evaluado_at: c.evaluadoAt || null });
  await sbFetch('candidatos', 'POST', row, '', { Prefer: 'resolution=merge-duplicates,return=minimal' });
};

// Lista de candidatos
const VC_CAND_TH = '<tr><th>#</th><th>Candidato</th><th>Vacante</th><th>Empresa</th><th>Compatibilidad</th><th>Estado</th><th>Fecha</th><th>Acciones</th></tr>';
function vcPrepararVistaCand() {
  const tb = document.getElementById('cand-tbody'), thead = tb?.closest('table')?.querySelector('thead');
  if (thead && !thead.dataset.vc) { thead.innerHTML = VC_CAND_TH; thead.dataset.vc = '1'; }
  const head = document.querySelector('#view-candidatos .section-header .flex');
  if (head && !document.getElementById('cand-f-vac')) {
    head.insertAdjacentHTML('afterbegin', `<select class="form-select" id="cand-f-vac" style="width:240px" onchange="VC.fVac=this.value;renderCandidatos()"></select>
      <button class="btn btn-ghost btn-sm" onclick="showView('vacantes')">📋 Vacantes</button>`);
  }
  const sel = document.getElementById('cand-f-vac');
  if (sel) {
    sel.innerHTML = `<option value="">Todas las vacantes</option>${SC.vacantes.map(v => `<option value="${v.id}">${VC_EST[v.estado]?.icon || ''} ${vcEsc(vcNombre(v))}</option>`).join('')}<option value="__sin">⚠️ Sin vacante</option>`;
    sel.value = VC.fVac || '';
  }
}
window.renderCandidatos = function () {
  if (VC.ok === null) { VC.ok = undefined; vcCargar().then(() => { if (SC.currentView === 'candidatos') renderCandidatos(); }); }
  vcPrepararVistaCand();
  const q = (document.getElementById('search-cand')?.value || '').toLowerCase();
  const verArch = document.getElementById('cand-mostrar-archivados')?.checked;
  const lista = SC.candidatos.filter(c => {
    if (VC.fVac === '__sin' ? !!c.vacanteId : (VC.fVac && c.vacanteId !== VC.fVac)) return false;
    if (!verArch && c.status === 'archivado' && VC.fVac !== '__sin') return false;
    const v = vcGet(c.vacanteId);
    return !q || `${c.name} ${c.cargo} ${v?.cargo || ''} ${c.email}`.toLowerCase().includes(q);
  });
  const tb = document.getElementById('cand-tbody'); if (!tb) return;
  if (!lista.length) { tb.innerHTML = `<tr><td colspan="8" class="text-muted text-sm" style="text-align:center;padding:24px">No hay candidatos${VC.fVac ? ' para este filtro' : ''}.${!verArch ? ' Activa “Mostrar archivados” para ver los archivados.' : ''}</td></tr>`; return; }
  tb.innerHTML = lista.map((c, i) => {
    const v = vcGet(c.vacanteId), emp = vcEmpresa(c.empresaId), area = vcArea(c.areaId), e = v ? VC_EST[v.estado] : null;
    const vacCell = v
      ? `<div style="font-weight:600">${vcEsc(v.cargo)}</div><div class="text-xs text-muted">${vcEsc(vcArea(v.areaId)?.name || '')}</div>
         <span class="vz-chip c-${e.c}" style="margin-top:2px">${e.icon} ${e.t} · ${vcContratados(v)}/${v.total}</span>`
      : `<div class="text-xs" style="color:#b45309">⚠️ Sin vacante</div><div class="text-xs text-muted">${vcEsc(c.cargo || '')}${area ? ' · ' + vcEsc(area.name) : ''}</div>`;
    return `<tr>
      <td class="text-muted">${i + 1}</td>
      <td><div style="font-weight:500">${vcEsc(c.name)}</div><div class="text-xs text-muted">${vcEsc(c.email || '—')}</div></td>
      <td style="min-width:170px">${vacCell}</td>
      <td>${emp ? `<span class="badge badge-blue">${vcEsc(emp.name)}</span>` : '—'}</td>
      <td style="min-width:140px">${c.score != null ? scoreBarHtml(c.score) : '<span class="text-muted text-sm">Sin evaluar</span>'}</td>
      <td>${c.status === 'contratado' ? '<span class="badge badge-blue">👤 Contratado</span>' : statusBadge(c.status)}${c.status === 'archivado' && c.motivoArchivo ? `<div class="text-xs text-muted" style="margin-top:2px">${vcEsc(c.motivoArchivo)}</div>` : ''}</td>
      <td class="text-xs text-muted">${vcEsc(c.date)}</td>
      <td><div class="flex gap-2"><button class="btn btn-ghost btn-sm" onclick="openEvaluacion('${c.id}')">📋 Evaluar</button>
        ${c.cvData ? `<button class="btn btn-ghost btn-sm" onclick="openPDFFromCand('${c.id}')">👁️</button>` : ''}</div></td></tr>`;
  }).join('');
};

// Nuevo candidato: se elige la vacante (área y cargo salen de ella)
function vcLlenarSelectVacante(sel, actual) {
  const ab = SC.vacantes.filter(v => v.estado === 'abierta');
  sel.innerHTML = `<option value="">— Sin vacante (el candidato quedará archivado) —</option>
    ${ab.map(v => `<option value="${v.id}">${vcEsc(vcNombre(v))} · ${Math.max(0, v.total - vcContratados(v))} cupo(s) libre(s)</option>`).join('')}`;
  sel.value = ab.some(v => v.id === actual) ? actual : '';
}
function vcAbrirNuevoCand(vacId) {
  const go = () => {
    let sel = document.getElementById('c-vacante');
    if (!sel) {
      const grid = document.getElementById('c-name')?.closest('.form-group')?.parentElement;
      grid?.insertAdjacentHTML('afterbegin', `<div class="form-group" style="grid-column:1/-1"><label class="form-label">Vacante *</label>
        <select class="form-select" id="c-vacante" onchange="vcSelVacanteCand()"></select>
        <div class="text-xs text-muted" style="margin-top:4px">El área y el cargo se toman de la vacante. Sin vacante el candidato queda archivado.</div></div>`);
      sel = document.getElementById('c-vacante');
    }
    const st = document.getElementById('c-status');
    if (st && !st.dataset.vc) { st.innerHTML = '<option value="pendiente">⏳ Pendiente de evaluación</option><option value="evaluacion">📋 En evaluación</option>'; st.dataset.vc = '1'; }
    vcLlenarSelectVacante(sel, vacId || (VC.fVac && VC.fVac !== '__sin' ? VC.fVac : ''));
    vcSelVacanteCand();
    openModal('modal-add-cand');
  };
  if (!VC.ok) vcCargar().then(go); else go();
}
window.vcAbrirNuevoCand = vcAbrirNuevoCand;
function vcSelVacanteCand() {
  const v = vcGet(document.getElementById('c-vacante')?.value), a = document.getElementById('c-area'), cg = document.getElementById('c-cargo');
  if (!a || !cg) return;
  if (v) {
    a.value = v.areaId; if (typeof updateCandPositions === 'function') updateCandPositions();
    if (![...cg.options].some(o => o.value === v.cargo)) cg.insertAdjacentHTML('beforeend', `<option value="${vcEsc(v.cargo)}">${vcEsc(v.cargo)}</option>`);
    cg.value = v.cargo;
    const emp = document.getElementById('c-empresa'); if (emp && v.empresaId) emp.value = v.empresaId;
  }
  a.disabled = !!v; cg.disabled = !!v;
}
window.vcSelVacanteCand = vcSelVacanteCand;
window.setupCandActions = function (el) {
  const btn = document.getElementById('btn-add-cand');
  if (btn) btn.setAttribute('onclick', 'vcAbrirNuevoCand()');
  if (can('write')) { if (btn) btn.style.display = ''; el.innerHTML = '<button class="btn btn-primary btn-sm" onclick="vcAbrirNuevoCand()">+ Nuevo Candidato</button>'; }
};

window.saveCandidato = function () {
  const name = document.getElementById('c-name').value.trim();
  const vacId = document.getElementById('c-vacante')?.value || '', v = vcGet(vacId);
  const areaId = v ? v.areaId : parseInt(document.getElementById('c-area').value);
  const cargo = v ? v.cargo : document.getElementById('c-cargo').value;
  if (!name) { showNotif('Escribe el nombre del candidato', 'error'); return; }
  if (!v && (!areaId || !cargo)) { showNotif('Elige la vacante (o el área y el cargo)', 'error'); return; }
  if (!v && !confirm('El candidato no está asociado a ninguna vacante y quedará ARCHIVADO.\n\n¿Registrarlo así?')) return;
  const c = { id: 'c' + Date.now(), name, email: document.getElementById('c-email').value, phone: document.getElementById('c-phone').value,
    areaId, cargo, empresaId: document.getElementById('c-empresa').value || v?.empresaId || '', vacanteId: v ? v.id : '',
    status: document.getElementById('c-status').value || 'pendiente', exp: document.getElementById('c-exp').value,
    date: new Date().toLocaleDateString('es-CO'), score: null, evaluation: null, notes: '',
    cvData: SC.pendingFile?.data || null, cvName: SC.pendingFile?.name || null };
  vcAplicarRegla(c);
  SC.candidatos.push(c);
  SC.pendingFile = null;
  const lbl = document.getElementById('cv-lbl'); if (lbl) lbl.textContent = 'Arrastra el PDF aquí o haz clic';
  ['c-name', 'c-email', 'c-phone', 'c-exp'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
  closeModal('modal-add-cand');
  sbSaveCand(c);
  showNotif(v ? `Candidato "${name}" registrado para ${v.cargo} ✅` : `Candidato "${name}" registrado y archivado (sin vacante)`);
  if (typeof syncToSheets === 'function') syncToSheets('candidatos');
  if (SC.currentView === 'vacantes') renderVacantes(true); else renderCandidatos();
};

// Evaluación frente a la vacante
(function envolverEvaluacion() {
  const original = window.openEvaluacion;
  if (typeof original !== 'function' || original.__vc) return;
  const envuelto = function (candId) {
    const r = original.apply(this, arguments);
    const c = SC.candidatos.find(x => x.id === candId), info = document.getElementById('eval-info');
    if (!c || !info) return r;
    const v = vcGet(c.vacanteId), e = v ? VC_EST[v.estado] : null, ed = vcPuedeEditar();
    const sel = ed ? `<select class="form-select" style="margin-top:8px" onchange="vcCambiarVacanteCand('${c.id}', this.value)">
        <option value="">— Sin vacante (queda archivado) —</option>
        ${SC.vacantes.filter(x => x.estado === 'abierta' || x.id === c.vacanteId).map(x => `<option value="${x.id}" ${x.id === c.vacanteId ? 'selected' : ''}>${vcEsc(vcNombre(x))}${x.estado !== 'abierta' ? ' (' + VC_EST[x.estado].t.toLowerCase() + ')' : ''}</option>`).join('')}</select>` : '';
    const borde = v ? ({ green: '#16a34a', red: '#dc2626', slate: '#64748b' })[e.c] : '#f59e0b';
    info.insertAdjacentHTML('afterbegin', `<div style="border:1px solid #e5e9f2;border-left:4px solid ${borde};border-radius:8px;padding:10px 12px;margin-bottom:14px">
      <div class="text-xs" style="font-weight:700;color:#64748b;text-transform:uppercase">Vacante evaluada</div>
      ${v ? `<div style="display:flex;justify-content:space-between;gap:8px;align-items:center;margin-top:4px;flex-wrap:wrap">
          <div><b style="color:var(--navy)">${vcEsc(v.cargo)}</b> <span class="text-xs text-muted">· ${vcEsc(vcArea(v.areaId)?.name || '')}</span></div>
          <span class="vz-chip c-${e.c}">${e.icon} ${e.t} · ${vcContratados(v)}/${v.total} cupos</span></div>
          ${v.requisitos ? `<div class="text-xs" style="margin-top:6px;white-space:pre-wrap"><b>Requisitos:</b> ${vcEsc(v.requisitos)}</div>` : ''}
          ${[v.salario, v.modalidad].filter(Boolean).length ? `<div class="text-xs text-muted" style="margin-top:4px">${vcEsc([v.salario, v.modalidad].filter(Boolean).join(' · '))}</div>` : ''}`
        : '<div class="text-sm" style="color:#b45309;margin-top:4px">⚠️ Este candidato no está asociado a una vacante: queda archivado hasta que lo asocies.</div>'}
      ${c.status === 'archivado' && c.motivoArchivo ? `<div class="text-xs text-muted" style="margin-top:4px">Archivado: ${vcEsc(c.motivoArchivo)}</div>` : ''}
      ${c.evaluadoPor ? `<div class="text-xs text-muted" style="margin-top:4px">Última evaluación: ${vcEsc(c.evaluadoPor)}${c.evaluadoAt ? ' · ' + new Date(c.evaluadoAt).toLocaleDateString('es-CO') : ''}</div>` : ''}
      ${sel}</div>`);
    // La lista de chequeo se toma del cargo de la vacante
    if (v && typeof renderChecklistUI === 'function') {
      const tpl = SC.checklists[v.cargo] || (typeof DEFAULT_CHECKLIST !== 'undefined' && typeof deepClone === 'function' ? deepClone(DEFAULT_CHECKLIST) : null);
      if (tpl) { renderChecklistUI(tpl, c.evaluation || {}); if (typeof calcScore === 'function') calcScore(); }
    }
    return r;
  };
  envuelto.__vc = true;
  window.openEvaluacion = envuelto;
})();

function vcCambiarVacanteCand(candId, vacId) {
  const c = SC.candidatos.find(x => x.id === candId); if (!c) return;
  const v = vcGet(vacId);
  if (!v && !confirm('Sin vacante el candidato quedará ARCHIVADO. ¿Continuar?')) { openEvaluacion(candId); return; }
  c.vacanteId = v ? v.id : '';
  if (v) { c.cargo = v.cargo; c.areaId = v.areaId; if (v.empresaId) c.empresaId = v.empresaId;
    if (c.status === 'archivado') c.status = v.estado === 'abierta' ? 'pendiente' : 'archivado'; }
  vcAplicarRegla(c);
  sbSaveCand(c);
  showNotif(v ? `Candidato asociado a ${v.cargo}` : 'Candidato sin vacante · archivado');
  openEvaluacion(candId);
}
window.vcCambiarVacanteCand = vcCambiarVacanteCand;

window.saveEvaluation = function () {
  const c = SC.candidatos.find(x => x.id === SC.currentCandId); if (!c) return;
  const evalData = {};
  document.querySelectorAll('.checklist-item').forEach(it => { evalData[it.dataset.id] = it.classList.contains('checked'); });
  c.evaluation = evalData;
  c.score = calcScore();
  c.notes = document.getElementById('eval-notes').value;
  c.status = document.getElementById('eval-status')?.value || c.status;
  c.evaluadoPor = SC.user?.name || ''; c.evaluadoAt = new Date().toISOString();
  vcAplicarRegla(c);
  sbSaveCand(c);
  if (typeof syncToSheets === 'function') syncToSheets('candidatos');
  showNotif(c.status === 'archivado' && !c.vacanteId ? `Evaluación guardada (${c.score}%) · el candidato sigue archivado por no tener vacante`
    : `Evaluación guardada · compatibilidad ${c.score}% ✅`);
  openEvaluacion(c.id);
};

// ─── Compatibilidad con el código anterior ──────────────────
window.getVacante = (cargo, areaId) => SC.vacantes.find(v => v.estado === 'abierta' && v.cargo === cargo && (!areaId || String(v.areaId) === String(areaId)));
window.getCuposOcupados = (cargo, areaId) => { const v = getVacante(cargo, areaId); return v ? vcContratados(v) : 0; };
window.getVacanteBadge = (cargo, areaId) => {
  const v = getVacante(cargo, areaId); if (!v) return '<span class="text-xs text-muted">Sin vacante</span>';
  const libres = v.total - vcContratados(v);
  return libres <= 0 ? '<span class="badge badge-red">🔴 Cupo lleno</span>' : `<span class="badge badge-green">🟢 ${libres}/${v.total} disponibles</span>`;
};
window.verificarCupoYArchivar = (cargo, areaId) => { const v = getVacante(cargo, areaId); if (v) verificarCupoVacante(v.id); };
window.openVacantesPanel = () => showView('vacantes');
window.VC = VC;
