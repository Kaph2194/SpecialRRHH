// ═══════════════════════════════════════════════════════════════
// SPECIAL RRHH · ACCESOS POR ÁREA Y DATOS COMPARTIDOS EN SUPABASE
//   · Accesos extra para el líder de un área (configurables en «Áreas»):
//     PESV, bodega documental, HSEQ en lectura, SIG en lectura y lectura
//     de Procesos y KPI de otras áreas. La base (RLS) aplica lo mismo.
//   · Datos que antes solo vivían en un navegador y ahora se comparten:
//     mallas de turnos, novedades de nómina (Siigo), checklists de
//     evaluación por cargo y datos de las empresas.
// ═══════════════════════════════════════════════════════════════

// Módulos y niveles que puede recibir el líder de un área (se guardan como 'modulo:nivel')
const AA_MODULOS = [
  ['pesv',   '🚦 PESV y SISI-PESV',        'Evaluación de los 24 pasos, plan, indicadores y documentos SISI', [['leer', 'Consultar'], ['editar', 'Gestionar (ver y editar)']]],
  ['bodega', '🗄 Bodega documental',        'Documentos de la compañía',                                      [['cargar', 'Cargar'], ['editar', 'Cargar y editar']]],
  ['sig',    '📚 Sistema de gestión (SIG)', 'Todos los documentos del SIG y Procesos y KPI de HSEQ & SIG',     [['leer', 'Consultar todo']]],
  ['hseq',   '🦺 HSEQ',                     'Políticas, capacitaciones, comités y certificaciones',            [['leer', 'Consultar']]],
];
const AA_ORDEN_NIVEL = { editar: 3, cargar: 2, leer: 1 };
const AA_NIVEL_TXT = { editar: 'Editar', cargar: 'Cargar', leer: 'Leer' };
const aaEsc = s => (typeof escH === 'function' ? escH(s) : String(s ?? ''));
const aaArea = id => (SC.areas || []).find(a => String(a.id) === String(id));
const aaRRHH = () => ['superadmin', 'analista_rrhh', 'lider_rrhh', 'juridico', 'gerencia'].includes(SC.user?.role);   // = fn_es_rrhh
const aaLeeTodo = () => ['superadmin', 'analista_rrhh', 'lider_rrhh', 'gerencia', 'juridico'].includes(SC.user?.role);

// ─── Accesos del líder conectado ─────────────────────────────
function scAccesos() {
  if (SC.user?.role !== 'lider_area' || typeof scMisAreas !== 'function') return [];
  const s = new Set();
  scMisAreas().forEach(id => (aaArea(id)?.accesos || []).forEach(x => s.add(x)));
  return [...s];
}
// Nivel más alto que tiene en un módulo: 'editar' | 'cargar' | 'leer' | null
function scNivel(modulo) {
  let mejor = null;
  scAccesos().forEach(x => {
    const [m, n] = String(x).split(':');
    if (m === modulo && (AA_ORDEN_NIVEL[n] || 0) > (AA_ORDEN_NIVEL[mejor] || 0)) mejor = n;
  });
  return mejor;
}
// Compatibilidad con los nombres anteriores (pesv, bodega, hseq_lectura, sig_lectura)
function scTieneAcceso(k) {
  if (k === 'pesv') return scNivel('pesv') === 'editar';
  if (k === 'bodega') return !!scNivel('bodega');
  if (k === 'hseq_lectura') return !!scNivel('hseq');
  if (k === 'sig_lectura') return !!scNivel('sig');
  return scAccesos().includes(k);
}
// Áreas cuyos Procesos y KPI puede consultar (sin gestionarlos)
function scAreasLectura() {
  if (SC.user?.role !== 'lider_area' || typeof scMisAreas !== 'function') return [];
  const s = new Set();
  scMisAreas().forEach(id => (aaArea(id)?.areasLectura || []).forEach(x => s.add(String(x))));
  if (scNivel('sig')) s.add('14');
  scMisAreas().forEach(x => s.delete(String(x)));
  return [...s];
}
Object.assign(window, { scAccesos, scNivel, scTieneAcceso, scAreasLectura });

// ─── Editor de accesos en el modal de Áreas ──────────────────
function aaRenderAccesos(area) {
  const box = document.getElementById('a-accesos'); if (!box) return;
  const acc = area?.accesos || [], lec = (area?.areasLectura || []).map(String);
  const otras = (SC.areas || []).filter(a => !area || String(a.id) !== String(area.id));
  box.innerHTML = `
    <label class="form-label">Accesos adicionales del líder de esta área</label>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:6px;margin-bottom:10px">
      ${AA_MODULOS.map(([m, t, d, niveles]) => {
        const actual = (acc.find(x => String(x).startsWith(m + ':')) || '').split(':')[1] || '';
        return `<div style="font-size:12px;border:1px solid #e5e9f2;border-radius:8px;padding:6px 8px">
          <b>${t}</b><div class="text-muted" style="margin-bottom:4px">${d}</div>
          <select class="form-select aa-niv" data-mod="${m}" style="padding:4px 8px;font-size:12px">
            <option value="">Sin acceso</option>${niveles.map(([n, nt]) => `<option value="${n}" ${actual === n ? 'selected' : ''}>${nt}</option>`).join('')}
          </select></div>`; }).join('')}
    </div>
    <label class="form-label">Puede consultar Procesos y KPI de estas áreas (solo lectura)</label>
    <div style="display:flex;flex-wrap:wrap;gap:6px">
      ${otras.map(a => `<label style="display:flex;gap:5px;align-items:center;font-size:12px;border:1px solid #e5e9f2;border-radius:99px;padding:3px 10px;cursor:pointer">
        <input type="checkbox" class="aa-lec" value="${aaEsc(a.id)}" ${lec.includes(String(a.id)) ? 'checked' : ''}>${aaEsc((a.icon || '') + ' ' + a.name)}</label>`).join('')}
    </div>`;
}
function aaLeerAccesos() {
  return {
    accesos: [...document.querySelectorAll('#a-accesos .aa-niv')].filter(s => s.value).map(s => s.dataset.mod + ':' + s.value),
    lectura: [...document.querySelectorAll('#a-accesos .aa-lec:checked')].map(c => c.value),
  };
}
const aaAccesosTxt = a => [
  ...(a.accesos || []).map(k => { const [m, n] = String(k).split(':'); const mod = AA_MODULOS.find(x => x[0] === m);
                                  return mod ? `${mod[1]}: ${AA_NIVEL_TXT[n] || n}` : k; }),
  ...((a.areasLectura || []).length ? ['👁 ' + a.areasLectura.map(id => aaArea(id)?.name || id).join(', ')] : []),
];
Object.assign(window, { aaRenderAccesos, aaLeerAccesos, aaAccesosTxt });

// ─── Datos compartidos (antes solo en el navegador) ──────────
const aaUpsert = (tabla, filas, conflicto) =>
  sbFetch(tabla, 'POST', filas, `?on_conflict=${conflicto}`, { Prefer: 'resolution=merge-duplicates,return=minimal' });

// Novedades de nómina (Siigo)
const aaNovDesdeFila = r => ({ id: r.id, empId: r.emp_id, empresaId: r.empresa_id, tipo: r.tipo, periodo: r.periodo,
  cantidad: r.cantidad, valor: Number(r.valor) || 0, descripcion: r.descripcion || '', estado: r.estado || 'pendiente',
  fechaCreacion: r.fecha_creacion || '', siigoId: r.siigo_id || null });
const aaNovAFila = n => ({ id: n.id, emp_id: n.empId, empresa_id: n.empresaId || null, tipo: n.tipo, periodo: n.periodo,
  cantidad: n.cantidad ?? null, valor: n.valor ?? null, descripcion: n.descripcion || '', estado: n.estado || 'pendiente',
  fecha_creacion: n.fechaCreacion || '', siigo_id: n.siigoId || null, creado_por: n.creadoPor || SC.user?.name || '' });
async function aaGuardarNovedades() {
  if (!SC.novedades?.length) return true;
  return (await aaUpsert('novedades_nomina', SC.novedades.map(aaNovAFila), 'id')) !== null;
}
async function aaBorrarNovedad(id) { return (await sbFetch('novedades_nomina', 'DELETE', null, `?id=eq.${encodeURIComponent(id)}`)) !== null; }

// Mallas de turnos
async function aaGuardarMallas(pares) {
  const filas = pares.filter(([e, p]) => SC.mallas?.[e]?.[p])
    .map(([e, p]) => ({ emp_id: e, periodo: p, malla: SC.mallas[e][p], updated_by: SC.user?.name || '', updated_at: new Date().toISOString() }));
  if (!filas.length) return true;
  return (await aaUpsert('mallas_turnos', filas, 'emp_id,periodo')) !== null;
}

// Checklist de evaluación por cargo
async function aaGuardarChecklist(cargo) {
  if (!cargo || !SC.checklists?.[cargo]) return true;
  return (await aaUpsert('checklists_cargo', { cargo, datos: SC.checklists[cargo], updated_by: SC.user?.name || '', updated_at: new Date().toISOString() }, 'cargo')) !== null;
}

// Datos editables de una empresa
const AA_EMP_CAMPOS = ['name', 'nit', 'color', 'ciudad', 'dir', 'tel', 'rep'];
async function aaGuardarEmpresa(e) {
  if (!e?.id) return true;
  const datos = {}; AA_EMP_CAMPOS.forEach(k => { if (e[k] !== undefined) datos[k] = e[k]; });
  return (await aaUpsert('empresas_config', { id: e.id, datos, updated_by: SC.user?.name || '', updated_at: new Date().toISOString() }, 'id')) !== null;
}
Object.assign(window, { aaGuardarNovedades, aaBorrarNovedad, aaGuardarMallas, aaGuardarChecklist, aaGuardarEmpresa });

// Carga al iniciar sesión (y sube lo que existiera solo en este navegador)
async function aaCargarCompartidos() {
  const rol = SC.user?.role; if (!rol) return;
  const tareas = [];
  tareas.push(sbFetch('empresas_config', 'GET', null, '?select=id,datos').then(async f => {
    if (!Array.isArray(f)) return;
    f.forEach(x => { const e = SC.empresas.find(y => y.id === x.id); if (e) Object.assign(e, x.datos || {}); else SC.empresas.push({ id: x.id, ...(x.datos || {}) }); });
    // Representante legal guardado antes solo en este navegador
    if (aaRRHH()) {
      let loc = []; try { loc = JSON.parse(localStorage.getItem('sc_empresas') || '[]'); } catch (e) {}
      const subir = SC.empresas.filter(e => !f.some(x => x.id === e.id) && loc.some(l => l.id === e.id && l.rep));
      for (const e of subir) { e.rep = e.rep || loc.find(l => l.id === e.id).rep; await aaGuardarEmpresa(e); }
    }
    try { populateSelects(); } catch (e) {}
  }));
  if (rol !== 'empleado') tareas.push(sbFetch('checklists_cargo', 'GET', null, '?select=cargo,datos').then(f => {
    if (!Array.isArray(f)) return;
    SC.checklists = SC.checklists || {}; f.forEach(x => { SC.checklists[x.cargo] = x.datos; });
  }));
  tareas.push(sbFetch('mallas_turnos', 'GET', null, '?select=emp_id,periodo,malla').then(f => {
    if (!Array.isArray(f)) return;
    SC.mallas = SC.mallas || {};
    f.forEach(x => { (SC.mallas[x.emp_id] = SC.mallas[x.emp_id] || {})[x.periodo] = x.malla; });
  }));
  if (aaLeeTodo()) tareas.push(sbFetch('novedades_nomina', 'GET', null, '?select=*&order=created_at.asc').then(async f => {
    if (!Array.isArray(f)) return;
    const db = f.map(aaNovDesdeFila);
    let loc = []; try { loc = JSON.parse(localStorage.getItem('sc_novedades') || '[]'); } catch (e) {}
    const solo = (Array.isArray(loc) ? loc : []).filter(n => n?.id && !db.some(d => d.id === n.id));
    if (solo.length && aaRRHH()) {
      const ok = await aaUpsert('novedades_nomina', solo.map(aaNovAFila), 'id');
      if (ok !== null) { db.push(...solo); try { localStorage.removeItem('sc_novedades'); } catch (e) {} }
    }
    SC.novedades = db;
  }));
  await Promise.all(tareas);
}
window.aaCargarCompartidos = aaCargarCompartidos;

// ═══════════════════════════════════════════════════════════════
// MATRIZ DE ACCESOS (RRHH): qué puede leer o editar cada rol y cada
// líder de área. Se calcula simulando cada perfil con las MISMAS
// funciones de permisos que usa la intranet (y que replica la base).
// ═══════════════════════════════════════════════════════════════
function aaSimular(user, fn) {
  const real = SC.user;
  try { SC.user = user; return fn(); } catch (e) { return '—'; } finally { SC.user = real; }
}
const aaF = n => (typeof window[n] === 'function' ? window[n] : null);   // funciones de permisos globales
const aaLlamar = (n, ...a) => { const f = aaF(n); return typeof f === 'function' ? !!f(...a) : false; };
function aaFilaMatriz(u) {
  const rrhh = ['superadmin', 'analista_rrhh', 'lider_rrhh', 'gerencia'].includes(u.role);
  const lee = rrhh || ['gerencia', 'juridico'].includes(u.role);
  const lider = u.role === 'lider_area';
  return aaSimular(u, () => {
    const lectura = lider ? scAreasLectura().map(id => aaArea(id)?.name || id) : [];
    return {
      empleados:  rrhh ? 'Editar' : lee ? 'Leer' : lider ? 'Su equipo' : 'Su ficha',
      nomina:     ['superadmin', 'analista_rrhh', 'lider_rrhh', 'juridico', 'gerencia'].includes(u.role) ? 'Editar' : lee ? 'Leer' : '—',
      vacaciones: rrhh ? 'Aprobar' : lee ? 'Leer' : lider ? 'Visto bueno (su área)' : 'Solicitar',
      bodega:     aaLlamar('puedeEditarBodega') ? 'Editar' : aaLlamar('puedeSubirBodega') ? 'Cargar' : 'Leer',
      sgd:        aaLlamar('sgdGestiona') ? 'Editar' : aaLlamar('sgdLeeTodo') ? 'Leer todo' : 'Publicados para él',
      kpi:        u.role === 'superadmin' ? 'Editar todo' : aaLlamar('sigVeTodo') ? (aaLlamar('sigPuedeGestionar', 'rrhh') ? 'Editar RRHH · Leer todo' : 'Leer todo')
                  : lider ? 'Editar su área' + (lectura.length ? ' · Leer ' + lectura.join(', ') : '') : '—',
      pesv:       aaLlamar('pesvPuedeEditar') ? 'Editar' : aaLlamar('pesvPuedeVer') ? 'Leer' : '—',
      hseq:       aaLlamar('puedeGestionarHSEQ') ? 'Editar' : aaLlamar('puedeVerHSEQ') ? 'Leer' : '—',
      areas:      aaLlamar('esRRHHoAdmin') ? 'Editar' : '—',
    };
  });
}
const AA_COLS = [['empleados', 'Empleados'], ['nomina', 'Nómina y bonos'], ['vacaciones', 'Vacaciones y permisos'], ['bodega', 'Bodega documental'],
                 ['sgd', 'SIG documental'], ['kpi', 'Procesos y KPI'], ['pesv', 'PESV y SISI-PESV'], ['hseq', 'HSEQ'], ['areas', 'Áreas y accesos']];
function aaChipNivel(v) {
  const t = String(v || '—');
  const c = t === '—' ? '#94a3b8' : /^(Editar|Aprobar|Gestionar)/.test(t) ? '#15803d' : /^Cargar/.test(t) ? '#b45309' : '#1d4ed8';
  const bg = t === '—' ? '#f1f5f9' : /^(Editar|Aprobar|Gestionar)/.test(t) ? '#dcfce7' : /^Cargar/.test(t) ? '#fef3c7' : '#dbeafe';
  return `<span style="display:inline-block;padding:2px 8px;border-radius:99px;font-size:11px;font-weight:600;color:${c};background:${bg}">${aaEsc(t)}</span>`;
}
function renderMatrizAccesos() {
  const el = document.getElementById('view-matriz-accesos'); if (!el) return;
  if (!aaLlamar('esRRHHoAdmin')) { el.innerHTML = VZ.empty('Solo Recursos Humanos puede ver la matriz de accesos.'); return; }
  const roles = [['superadmin', 'Super Admin'], ['lider_rrhh', 'Líder RRHH'], ['analista_rrhh', 'Analista RRHH'], ['gerencia', 'Gerencia'],
                 ['juridico', 'Jurídica'], ['empleado', 'Colaborador']];
  const filas = roles.map(([r, t]) => ({ grupo: 'Roles', nombre: t, u: { id: 'sim', role: r, name: 'Simulado' } }));
  (SC.areas || []).forEach(a => filas.push({ grupo: 'Líderes de área', nombre: `${a.icon || ''} Líder · ${a.name}`, area: a,
    u: { id: 'sim', role: 'lider_area', name: 'Simulado', areaId: String(a.id), areas: [String(a.id)], areasTipo: { [a.id]: 'titular' } } }));
  const filasHtml = filas.map((f, i) => {
    const m = aaFilaMatriz(f.u);
    const cab = i === 0 || filas[i - 1].grupo !== f.grupo ? `<tr><td colspan="${AA_COLS.length + 1}" style="background:#f8fafc;font-weight:700;font-size:12px;color:#475569;padding:6px 10px">${f.grupo}</td></tr>` : '';
    return cab + `<tr><td style="white-space:nowrap;font-weight:600;font-size:12px">${aaEsc(f.nombre)}
        ${f.area && aaLlamar('esRRHHoAdmin') ? `<button class="btn btn-ghost btn-sm" style="padding:1px 6px;font-size:10px" onclick="showView('areas');setTimeout(()=>editArea(${Number(f.area.id)}),200)">✏️</button>` : ''}</td>
      ${AA_COLS.map(([k]) => `<td>${aaChipNivel(m[k])}</td>`).join('')}</tr>`;
  }).join('');
  el.innerHTML = `
    <div class="vz-head"><h2>Matriz de accesos<small>Qué puede leer o editar cada rol y cada líder de área · calculada con las reglas reales de la intranet</small></h2>
      <div class="vz-head-actions"><button class="btn btn-ghost btn-sm" onclick="aaExportarMatriz()">⬇️ Exportar</button></div></div>
    <div class="info-box mb-3" style="font-size:12px">Los accesos extra de un líder (PESV, bodega, SIG, HSEQ y lectura de otras áreas) se configuran en
      <b>Áreas → ✏️ Editar área</b>. La base de datos aplica las mismas reglas, así que lo que ves aquí es lo que cada persona puede hacer.</div>
    <div class="glass-card" style="overflow:auto"><table class="data-table" style="min-width:1100px">
      <thead><tr><th>Perfil</th>${AA_COLS.map(([, t]) => `<th style="font-size:11px">${t}</th>`).join('')}</tr></thead>
      <tbody>${filasHtml}</tbody></table></div>`;
  el.dataset.filas = JSON.stringify(filas.map(f => [f.nombre, ...AA_COLS.map(([k]) => aaFilaMatriz(f.u)[k])]));
}
function aaExportarMatriz() {
  let filas = []; try { filas = JSON.parse(document.getElementById('view-matriz-accesos')?.dataset.filas || '[]'); } catch (e) {}
  const csv = [['Perfil', ...AA_COLS.map(c => c[1])], ...filas].map(r => r.map(x => `"${String(x).replace(/"/g, '""')}"`).join(';')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
  a.download = 'matriz_accesos.csv'; a.click();
}
Object.assign(window, { renderMatrizAccesos, aaExportarMatriz, aaFilaMatriz });
