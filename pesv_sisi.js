// ═══════════════════════════════════════════════════════════════
// SPECIAL RRHH · SISI-PESV
// Repositorio por EMPRESA de los documentos del PESV que se reportan a
// Supertransporte (SISI): modelos de cartas, políticas, designaciones,
// actas, certificaciones, procedimientos, formatos e informes, asociados
// a los 24 pasos de la Resolución 40595 de 2022.
//   · Gestionan: quien edita el PESV (RRHH, líder HSEQ, líder con PESV «editar»).
//   · Consultan: Gerencia, Jurídica y líderes con PESV «leer».
//   · Tabla pesv_sisi (RLS) · archivos en el bucket 'sig' bajo pesv/sisi/…
// ═══════════════════════════════════════════════════════════════

const SISI_CATS = [
  ['politica',      '📜', 'Políticas'],
  ['carta',         '✉️', 'Cartas y comunicados'],
  ['designacion',   '🧑‍💼', 'Designaciones y nombramientos'],
  ['acta',          '📝', 'Actas (comité de seguridad vial)'],
  ['certificacion', '🎓', 'Certificaciones'],
  ['procedimiento', '⚙️', 'Procedimientos, planes y programas'],
  ['formato',       '🗂', 'Formatos y registros'],
  ['informe',       '📊', 'Informes y reportes SISI'],
  ['otro',          '📁', 'Otros'],
];
const SISI_ESTADOS = { borrador: ['Borrador', '#64748b', '#f1f5f9'], vigente: ['Vigente', '#15803d', '#dcfce7'],
                       reportado: ['Reportado en SISI', '#1d4ed8', '#dbeafe'], vencido: ['Vencido', '#b91c1c', '#fee2e2'] };
// Documentos base que la norma pide expresamente (pasos 1 a 3)
const SISI_SUGERIDOS = [
  { paso: 1, categoria: 'designacion', titulo: 'Designación del líder del PESV' },
  { paso: 2, categoria: 'acta',        titulo: 'Acto de conformación del comité de seguridad vial' },
  { paso: 3, categoria: 'politica',    titulo: 'Política de seguridad vial firmada' },
];
const SS = { docs: [], cargado: false, error: null, cat: 'todas', tipo: 'todos', paso: '', q: '' };
const ssEsc = s => (typeof VZ !== 'undefined' && VZ.esc ? VZ.esc(s) : (typeof escH === 'function' ? escH(s) : String(s ?? '')));
const ssHoy = () => new Date().toISOString().slice(0, 10);
const ssEmpresa = () => (typeof PV !== 'undefined' && PV.empresa) || 'emp1';
const ssEmpresaNombre = id => (SC.empresas || []).find(e => e.id === id)?.name || id;
const ssPasoTitulo = n => (typeof PESV_PASOS !== 'undefined' ? PESV_PASOS.find(p => p.n === Number(n))?.titulo : '') || '';
const ssEstado = d => (d.vigencia_hasta && d.vigencia_hasta < ssHoy() && d.estado !== 'borrador') ? 'vencido' : d.estado;
const ssEdita = () => typeof pesvPuedeEditar === 'function' && pesvPuedeEditar();

async function sisiCargar() {
  const r = await sbFetch('pesv_sisi', 'GET', null, '?select=*&order=categoria.asc,titulo.asc');
  SS.cargado = true;
  SS.error = r === null ? 'tabla' : null;
  SS.docs = Array.isArray(r) ? r : [];
}

async function pesvSisi(el) {
  if (!SS.cargado) { el.innerHTML = '<div class="vz-empty">Cargando SISI-PESV…</div>'; await sisiCargar(); }
  if (SS.error) { el.innerHTML = VZ.empty('El repositorio SISI-PESV aún no está activado en la base de datos (supabase_pesv_empresas_sisi.sql).'); return; }
  const emp = ssEmpresa(), edita = ssEdita();
  const deEmp = SS.docs.filter(d => d.empresa_id === emp);
  const docs = deEmp.filter(d =>
    (SS.cat === 'todas' || d.categoria === SS.cat) && (SS.tipo === 'todos' || d.tipo === SS.tipo) &&
    (!SS.paso || String(d.paso || '') === String(SS.paso)) &&
    (!SS.q || (d.titulo + ' ' + (d.descripcion || '')).toLowerCase().includes(SS.q.toLowerCase())));
  // Cobertura: pasos con al menos un documento vigente o reportado
  const conDoc = new Set(deEmp.filter(d => ['vigente', 'reportado'].includes(ssEstado(d)) && d.paso).map(d => Number(d.paso)));
  const vencidos = deEmp.filter(d => ssEstado(d) === 'vencido').length;
  const porVencer = deEmp.filter(d => d.vigencia_hasta && ssEstado(d) !== 'vencido' && d.vigencia_hasta <= new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10)).length;
  const faltan = SISI_SUGERIDOS.filter(s => !deEmp.some(d => Number(d.paso) === s.paso && d.categoria === s.categoria));
  const kpi = (t, v, c) => `<div class="stat-card" style="padding:10px 14px;flex:1;min-width:150px"><div class="stat-label">${t}</div><div class="stat-value" style="font-size:20px;color:${c || 'var(--navy)'}">${v}</div></div>`;
  el.innerHTML = `
    <div class="info-box mb-3" style="font-size:12px">📁 Documentos del PESV de <b>${ssEsc(ssEmpresaNombre(emp))}</b> para el reporte en el <b>SISI</b> de Supertransporte:
      modelos de cartas, políticas, designaciones, actas, certificaciones, procedimientos y formatos, asociados a cada paso de la Resolución 40595 de 2022.
      ${edita ? '' : '<br>🔒 Consulta de solo lectura.'}</div>
    <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:12px">
      ${kpi('Documentos', deEmp.length)}${kpi('Modelos / plantillas', deEmp.filter(d => d.tipo === 'modelo').length)}
      ${kpi('Pasos con documento vigente', `${conDoc.size}/24`, conDoc.size >= 24 ? '#15803d' : conDoc.size >= 12 ? '#b45309' : '#b91c1c')}
      ${kpi('Vencidos · por vencer (30 días)', `${vencidos} · ${porVencer}`, vencidos ? '#b91c1c' : porVencer ? '#b45309' : '#15803d')}
    </div>
    ${faltan.length && edita ? `<div class="glass-card p-3 mb-3" style="border-left:4px solid #f59e0b;font-size:12px"><b>Documentos base pendientes:</b>
      ${faltan.map(s => `<button class="btn btn-ghost btn-sm" style="margin:2px" onclick="sisiEditar(null, ${s.paso}, '${s.categoria}', '${ssEsc(s.titulo)}')">+ ${ssEsc(s.titulo)} (paso ${s.paso})</button>`).join('')}</div>` : ''}
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px">
      <select class="form-select" style="width:auto" onchange="SS.cat=this.value;pesvPintarTab()"><option value="todas">Todas las categorías</option>
        ${SISI_CATS.map(([k, i, t]) => `<option value="${k}" ${SS.cat === k ? 'selected' : ''}>${i} ${t}</option>`).join('')}</select>
      <select class="form-select" style="width:auto" onchange="SS.tipo=this.value;pesvPintarTab()">
        ${[['todos', 'Modelos y documentos'], ['modelo', 'Solo modelos'], ['documento', 'Solo documentos']].map(([k, t]) => `<option value="${k}" ${SS.tipo === k ? 'selected' : ''}>${t}</option>`).join('')}</select>
      <select class="form-select" style="width:auto;max-width:260px" onchange="SS.paso=this.value;pesvPintarTab()"><option value="">Todos los pasos</option>
        ${Array.from({ length: 24 }, (_, i) => i + 1).map(n => `<option value="${n}" ${String(SS.paso) === String(n) ? 'selected' : ''}>Paso ${n} · ${ssEsc(ssPasoTitulo(n)).slice(0, 40)}</option>`).join('')}</select>
      <input class="form-input" id="ss-buscar" style="width:200px" placeholder="Buscar…" value="${ssEsc(SS.q)}" oninput="sisiBuscar(this.value)">
      <span style="flex:1"></span>
      ${edita ? '<button class="btn btn-primary btn-sm" onclick="sisiEditar()">+ Cargar documento</button>' : ''}
    </div>
    ${!docs.length ? VZ.empty(deEmp.length ? 'Ningún documento coincide con el filtro.' : 'Aún no hay documentos SISI-PESV para esta empresa.') :
      SISI_CATS.filter(([k]) => docs.some(d => d.categoria === k)).map(([k, i, t]) => `
      <div class="mb-3"><div style="font-weight:700;color:var(--navy);margin:6px 0">${i} ${t} <span class="badge badge-grey">${docs.filter(d => d.categoria === k).length}</span></div>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:8px">
        ${docs.filter(d => d.categoria === k).map(sisiTarjeta).join('')}</div></div>`).join('')}`;
}
function sisiBuscar(v) {
  SS.q = v; clearTimeout(SS.t);
  SS.t = setTimeout(() => {
    pesvPintarTab();
    const i = document.getElementById('ss-buscar');
    if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
  }, 300);
}
function sisiTarjeta(d) {
  const [et, ec, eb] = SISI_ESTADOS[ssEstado(d)] || SISI_ESTADOS.vigente;
  const edita = ssEdita();
  return `<div class="glass-card p-3" style="display:flex;flex-direction:column;gap:4px">
    <div style="display:flex;justify-content:space-between;gap:6px;align-items:flex-start">
      <div style="font-weight:600;font-size:13px;color:var(--navy)">${ssEsc(d.titulo)}</div>
      <span style="white-space:nowrap;padding:2px 8px;border-radius:99px;font-size:10px;font-weight:700;color:${ec};background:${eb}">${et}</span></div>
    <div class="text-xs text-muted">${d.tipo === 'modelo' ? '🧩 Modelo / plantilla' : '📄 Documento'} · v${ssEsc(d.version || '1')}${d.paso ? ` · Paso ${d.paso}: ${ssEsc(ssPasoTitulo(d.paso))}` : ''}</div>
    ${d.descripcion ? `<div class="text-xs">${ssEsc(d.descripcion)}</div>` : ''}
    <div class="text-xs text-muted">${d.vigencia_hasta ? `Vigente hasta ${ssEsc(d.vigencia_hasta)}` : 'Sin fecha de vencimiento'}${d.reportado_sisi ? ` · Reportado en SISI ${ssEsc(d.reportado_sisi)}` : ''}</div>
    <div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:4px">
      ${d.archivo_ruta ? `<button class="btn btn-ghost btn-sm" onclick="sisiAbrir('${ssEsc(d.id)}')">👁️ ${ssEsc(d.archivo_nombre || 'Abrir')}</button>` : '<span class="badge badge-grey">Sin archivo</span>'}
      ${edita ? `<button class="btn btn-ghost btn-sm" onclick="sisiEditar('${ssEsc(d.id)}')">✏️</button>
        ${d.tipo === 'modelo' ? `<button class="btn btn-ghost btn-sm" onclick="sisiCopiar('${ssEsc(d.id)}')" title="Copiar a otra empresa">⧉ Otra empresa</button>` : ''}
        <button class="btn btn-ghost btn-sm" style="color:#b91c1c" onclick="sisiBorrar('${ssEsc(d.id)}')">🗑</button>` : ''}
    </div></div>`;
}
function sisiAbrir(id) { const d = SS.docs.find(x => x.id === id); if (d?.archivo_ruta) sigAbrir(d.archivo_ruta); }

function sisiEditar(id, paso, categoria, titulo) {
  if (!ssEdita()) return;
  const d = id ? SS.docs.find(x => x.id === id) : { categoria: categoria || 'carta', tipo: 'documento', paso: paso || '', titulo: titulo || '', estado: 'vigente', version: '1' };
  if (!d) return;
  pesvModal(id ? '✏️ Editar documento SISI-PESV' : '📁 Cargar documento SISI-PESV · ' + ssEmpresaNombre(ssEmpresa()), `
    <div class="form-group"><label class="form-label">Título *</label><input class="form-input" id="ss-titulo" maxlength="160" value="${ssEsc(d.titulo)}" placeholder="Ej.: Carta de compromiso de la alta dirección"></div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Categoría</label><select class="form-select" id="ss-cat">${SISI_CATS.map(([k, i, t]) => `<option value="${k}" ${d.categoria === k ? 'selected' : ''}>${i} ${t}</option>`).join('')}</select></div>
      <div class="form-group"><label class="form-label">Tipo</label><select class="form-select" id="ss-tipo">
        <option value="documento" ${d.tipo === 'documento' ? 'selected' : ''}>📄 Documento (firmado / vigente)</option>
        <option value="modelo" ${d.tipo === 'modelo' ? 'selected' : ''}>🧩 Modelo / plantilla</option></select></div></div>
    <div class="form-group"><label class="form-label">Paso de la Resolución 40595</label><select class="form-select" id="ss-paso"><option value="">— Sin paso —</option>
      ${Array.from({ length: 24 }, (_, i) => i + 1).map(n => `<option value="${n}" ${String(d.paso || '') === String(n) ? 'selected' : ''}>Paso ${n} · ${ssEsc(ssPasoTitulo(n))}</option>`).join('')}</select></div>
    <div class="form-group"><label class="form-label">Descripción</label><textarea class="form-textarea" id="ss-desc" rows="2">${ssEsc(d.descripcion || '')}</textarea></div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Versión</label><input class="form-input" id="ss-ver" value="${ssEsc(d.version || '1')}" maxlength="20"></div>
      <div class="form-group"><label class="form-label">Vigente hasta</label><input class="form-input" type="date" id="ss-vig" value="${ssEsc(d.vigencia_hasta || '')}"></div></div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Estado</label><select class="form-select" id="ss-estado">
        ${['borrador', 'vigente', 'reportado'].map(k => `<option value="${k}" ${d.estado === k ? 'selected' : ''}>${SISI_ESTADOS[k][0]}</option>`).join('')}</select></div>
      <div class="form-group"><label class="form-label">Reportado en SISI el</label><input class="form-input" type="date" id="ss-rep" value="${ssEsc(d.reportado_sisi || '')}"></div></div>
    <div class="form-group"><label class="form-label">Archivo ${id ? '(opcional: reemplaza el actual)' : ''}</label>
      <input class="form-input" type="file" id="ss-file" accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg">
      ${d.archivo_nombre ? `<div class="text-xs text-muted mt-1">Actual: ${ssEsc(d.archivo_nombre)}</div>` : ''}</div>
    <div class="flex gap-3 mt-2"><button class="btn btn-ghost" style="flex:1" onclick="closeModal('modal-pesv')">Cancelar</button>
      <button class="btn btn-primary" style="flex:1" id="ss-btn" onclick="sisiGuardar(${id ? `'${ssEsc(id)}'` : 'null'})">💾 Guardar</button></div>`, 640);
}
async function sisiGuardar(id) {
  if (!ssEdita()) return;
  const v = k => document.getElementById(k)?.value.trim() || '';
  const titulo = v('ss-titulo');
  if (!titulo) { showNotif('Escribe el título del documento', 'error'); return; }
  const previo = id ? SS.docs.find(x => x.id === id) : null;
  const file = document.getElementById('ss-file')?.files?.[0];
  if (file && file.size > (typeof PESV_MAX_BYTES !== 'undefined' ? PESV_MAX_BYTES : 10485760)) { showNotif('El archivo supera 10 MB', 'error'); return; }
  const nuevoId = id || 'ss' + Date.now();
  const fila = { id: nuevoId, empresa_id: previo?.empresa_id || ssEmpresa(), titulo, categoria: v('ss-cat'), tipo: v('ss-tipo'),
                 paso: v('ss-paso') ? Number(v('ss-paso')) : null, descripcion: v('ss-desc'), version: v('ss-ver') || '1',
                 vigencia_hasta: v('ss-vig') || null, estado: v('ss-estado') || 'vigente', reportado_sisi: v('ss-rep') || null,
                 updated_by: SC.user?.name || '', updated_at: new Date().toISOString(),
                 ...(previo ? {} : { creado_por: SC.user?.name || '' }) };
  if (fila.estado === 'reportado' && !fila.reportado_sisi) fila.reportado_sisi = ssHoy();
  const btn = document.getElementById('ss-btn'); if (btn) { btn.disabled = true; btn.textContent = '⏳ Guardando…'; }
  try {
    if (file) {
      const ruta = `pesv/sisi/${fila.empresa_id}/${nuevoId}/${Date.now()}_${sigNombreSeguro(file.name)}`;
      await sigSubir(ruta, file);
      fila.archivo_ruta = ruta; fila.archivo_nombre = file.name;
    }
  } catch (e) { showNotif('No se pudo subir el archivo: ' + e.message, 'error'); if (btn) { btn.disabled = false; btn.textContent = '💾 Guardar'; } return; }
  const r = await sbFetch('pesv_sisi', 'POST', fila, '?on_conflict=id', { Prefer: 'resolution=merge-duplicates,return=representation' });
  if (btn) { btn.disabled = false; btn.textContent = '💾 Guardar'; }
  if (r === null) return;
  // El archivo anterior se borra si ya nadie lo usa
  if (file && previo?.archivo_ruta && !SS.docs.some(x => x.id !== id && x.archivo_ruta === previo.archivo_ruta)) sigBorrar(previo.archivo_ruta).catch(() => {});
  const guardado = Array.isArray(r) && r[0] ? r[0] : { ...previo, ...fila };
  SS.docs = SS.docs.filter(x => x.id !== nuevoId).concat([guardado]);
  if (typeof registrarAuditoria === 'function') registrarAuditoria(previo ? 'editar' : 'crear', 'pesv_sisi', nuevoId, `${ssEmpresaNombre(fila.empresa_id)} · ${titulo}`);
  closeModal('modal-pesv'); showNotif('📁 Documento SISI-PESV guardado');
  pesvPintarTab();
}
async function sisiBorrar(id) {
  const d = SS.docs.find(x => x.id === id); if (!d || !ssEdita()) return;
  if (!confirm(`¿Eliminar "${d.titulo}" del SISI-PESV de ${ssEmpresaNombre(d.empresa_id)}?`)) return;
  const r = await sbFetch('pesv_sisi', 'DELETE', null, `?id=eq.${encodeURIComponent(id)}`);
  if (r === null) return;
  if (d.archivo_ruta && !SS.docs.some(x => x.id !== id && x.archivo_ruta === d.archivo_ruta)) sigBorrar(d.archivo_ruta).catch(() => {});
  SS.docs = SS.docs.filter(x => x.id !== id);
  if (typeof registrarAuditoria === 'function') registrarAuditoria('eliminar', 'pesv_sisi', id, d.titulo);
  showNotif('Documento eliminado'); pesvPintarTab();
}
// Un modelo se puede reutilizar en otras empresas (comparte el mismo archivo)
function sisiCopiar(id) {
  const d = SS.docs.find(x => x.id === id); if (!d || !ssEdita()) return;
  const otras = (SC.empresas || []).filter(e => e.id !== d.empresa_id);
  const ya = e => SS.docs.some(x => x.empresa_id === e.id && x.titulo === d.titulo);
  pesvModal('⧉ Copiar modelo a otras empresas', `
    <div class="text-sm mb-2">Copiar <b>${ssEsc(d.titulo)}</b> al SISI-PESV de:</div>
    <div style="display:flex;flex-direction:column;gap:4px">${otras.map(e => `<label style="display:flex;gap:8px;align-items:center;font-size:13px">
      <input type="checkbox" class="ss-cp" value="${ssEsc(e.id)}" ${ya(e) ? 'disabled' : ''}>${ssEsc(e.name)}
      ${ya(e) ? '<span class="text-xs text-muted">(ya lo tiene)</span>' : ''}</label>`).join('')}</div>
    <div class="flex gap-3 mt-3"><button class="btn btn-ghost" style="flex:1" onclick="closeModal('modal-pesv')">Cancelar</button>
      <button class="btn btn-primary" style="flex:1" onclick="sisiConfirmarCopia('${ssEsc(id)}')">⧉ Copiar</button></div>`, 480);
}
async function sisiConfirmarCopia(id) {
  const d = SS.docs.find(x => x.id === id); if (!d || !ssEdita()) return;
  const destinos = [...document.querySelectorAll('.ss-cp:checked')].map(c => c.value);
  if (!destinos.length) { showNotif('Elige al menos una empresa', 'error'); return; }
  const base = Date.now();
  const filas = destinos.map((e, i) => {
    const f = { ...d, id: 'ss' + base + '_' + i, empresa_id: e, estado: 'borrador', reportado_sisi: null,
                creado_por: SC.user?.name || '', updated_by: SC.user?.name || '', updated_at: new Date().toISOString() };
    delete f.created_at; return f;
  });
  const r = await sbFetch('pesv_sisi', 'POST', filas, '', { Prefer: 'return=representation' });
  if (r === null) return;
  SS.docs.push(...(Array.isArray(r) && r.length ? r : filas));
  closeModal('modal-pesv'); showNotif(`⧉ Modelo copiado a ${destinos.length} empresa(s)`); pesvPintarTab();
}
Object.assign(window, { pesvSisi, sisiCargar, sisiBuscar, sisiAbrir, sisiEditar, sisiGuardar, sisiBorrar, sisiCopiar, sisiConfirmarCopia, SS });
