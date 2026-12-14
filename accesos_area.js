// ═══════════════════════════════════════════════════════════════
// SPECIAL RRHH · ACCESOS POR ÁREA Y DATOS COMPARTIDOS EN SUPABASE
//   · Accesos extra para el líder de un área (configurables en «Áreas»):
//     PESV, bodega documental, HSEQ en lectura, SIG en lectura y lectura
//     de Procesos y KPI de otras áreas. La base (RLS) aplica lo mismo.
//   · Datos que antes solo vivían en un navegador y ahora se comparten:
//     mallas de turnos, novedades de nómina (Siigo), checklists de
//     evaluación por cargo y datos de las empresas.
// ═══════════════════════════════════════════════════════════════

const AA_ACCESOS = [
  ['pesv',         '🚦 PESV · Seguridad Vial',   'Gestiona el módulo PESV (autoevaluación, plan, indicadores)'],
  ['bodega',       '🗄 Bodega documental',        'Carga documentos a la bodega'],
  ['hseq_lectura', '🦺 HSEQ (lectura)',           'Consulta el módulo HSEQ'],
  ['sig_lectura',  '📚 SIG (lectura)',            'Consulta Procesos y KPI del área HSEQ & SIG'],
];
const aaEsc = s => (typeof escH === 'function' ? escH(s) : String(s ?? ''));
const aaArea = id => (SC.areas || []).find(a => String(a.id) === String(id));
const aaRRHH = () => ['superadmin', 'analista_rrhh', 'lider_rrhh', 'juridico'].includes(SC.user?.role);   // = fn_es_rrhh
const aaLeeTodo = () => ['superadmin', 'analista_rrhh', 'lider_rrhh', 'gerencia', 'juridico'].includes(SC.user?.role);

// ─── Accesos del líder conectado ─────────────────────────────
function scAccesos() {
  if (SC.user?.role !== 'lider_area' || typeof scMisAreas !== 'function') return [];
  const s = new Set();
  scMisAreas().forEach(id => (aaArea(id)?.accesos || []).forEach(x => s.add(x)));
  return [...s];
}
function scTieneAcceso(k) { return scAccesos().includes(k); }
// Áreas cuyos Procesos y KPI puede consultar (sin gestionarlos)
function scAreasLectura() {
  if (SC.user?.role !== 'lider_area' || typeof scMisAreas !== 'function') return [];
  const s = new Set();
  scMisAreas().forEach(id => (aaArea(id)?.areasLectura || []).forEach(x => s.add(String(x))));
  if (scTieneAcceso('sig_lectura')) s.add('14');
  scMisAreas().forEach(x => s.delete(String(x)));
  return [...s];
}
Object.assign(window, { scAccesos, scTieneAcceso, scAreasLectura });

// ─── Editor de accesos en el modal de Áreas ──────────────────
function aaRenderAccesos(area) {
  const box = document.getElementById('a-accesos'); if (!box) return;
  const acc = area?.accesos || [], lec = (area?.areasLectura || []).map(String);
  const otras = (SC.areas || []).filter(a => !area || String(a.id) !== String(area.id));
  box.innerHTML = `
    <label class="form-label">Accesos adicionales del líder de esta área</label>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:6px;margin-bottom:10px">
      ${AA_ACCESOS.map(([k, t, d]) => `<label style="display:flex;gap:8px;align-items:flex-start;font-size:12px;border:1px solid #e5e9f2;border-radius:8px;padding:6px 8px;cursor:pointer">
        <input type="checkbox" class="aa-acc" value="${k}" ${acc.includes(k) ? 'checked' : ''}><span><b>${t}</b><br><span class="text-muted">${d}</span></span></label>`).join('')}
    </div>
    <label class="form-label">Puede consultar Procesos y KPI de estas áreas (solo lectura)</label>
    <div style="display:flex;flex-wrap:wrap;gap:6px">
      ${otras.map(a => `<label style="display:flex;gap:5px;align-items:center;font-size:12px;border:1px solid #e5e9f2;border-radius:99px;padding:3px 10px;cursor:pointer">
        <input type="checkbox" class="aa-lec" value="${aaEsc(a.id)}" ${lec.includes(String(a.id)) ? 'checked' : ''}>${aaEsc((a.icon || '') + ' ' + a.name)}</label>`).join('')}
    </div>`;
}
function aaLeerAccesos() {
  return {
    accesos: [...document.querySelectorAll('#a-accesos .aa-acc:checked')].map(c => c.value),
    lectura: [...document.querySelectorAll('#a-accesos .aa-lec:checked')].map(c => c.value),
  };
}
const aaAccesosTxt = a => [
  ...(a.accesos || []).map(k => (AA_ACCESOS.find(x => x[0] === k) || [k, k])[1]),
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
