// ═══════════════════════════════════════════════════════════════
// SPECIAL RRHH · GESTIÓN DOCUMENTAL DEL SIG
// Listado maestro de todos los documentos de la compañía, con sus
// versiones y el flujo:
//   Creación (HSEQ) → Revisión (líder asignado) → Aprobación (Gerencia)
//   → Aprobado → Publicado (HSEQ). Al publicar, la versión anterior
//   queda obsoleta.
// Lectura: HSEQ, Gerencia y RRHH siempre; los líderes que HSEQ
// autorice; y todo el personal si el documento es "visible para
// colaboradores".
// La regla real está en Supabase (supabase_gestion_documental.sql);
// aquí solo se arma la interfaz. Los cambios de estado pasan por la
// función gd_transicion() de la base.
// ═══════════════════════════════════════════════════════════════

const SGD_TIPOS = [
  { k: 'manual',        t: 'Manual',        icon: '📘', c: '#2563eb' },
  { k: 'politica',      t: 'Política',      icon: '🏛', c: '#111f4d' },
  { k: 'proceso',       t: 'Caracterización de proceso', icon: '🔁', c: '#0d9488' },
  { k: 'procedimiento', t: 'Procedimiento', icon: '📋', c: '#7c3aed' },
  { k: 'instructivo',   t: 'Instructivo',   icon: '🧭', c: '#ea580c' },
  { k: 'programa',      t: 'Programa',      icon: '🗓', c: '#16a34a' },
  { k: 'plan',          t: 'Plan',          icon: '🎯', c: '#0ea5e9' },
  { k: 'matriz',        t: 'Matriz',        icon: '🧮', c: '#b45309' },
  { k: 'formato',       t: 'Formato',       icon: '🗂', c: '#475569' },
  { k: 'guia',          t: 'Guía',          icon: '📗', c: '#15803d' },
  { k: 'otro',          t: 'Otro',          icon: '📄', c: '#64748b' },
];
const SGD_ESTADOS = [
  { k: 'creacion',   t: 'Creación',      c: 'slate',  icon: '✏️' },
  { k: 'revision',   t: 'En revisión',   c: 'amber',  icon: '🔍' },
  { k: 'aprobacion', t: 'En aprobación', c: 'purple', icon: '🏛' },
  { k: 'aprobado',   t: 'Aprobado',      c: 'blue',   icon: '✅' },
  { k: 'publicado',  t: 'Publicado',     c: 'green',  icon: '📢' },
  { k: 'obsoleto',   t: 'Obsoleto',      c: 'red',    icon: '🗄' },
];
const SGD_MAX_BYTES = 25 * 1024 * 1024;
const SGD = { docs: [], vers: [], lectores: [], lideres: null, cargado: false, error: null,
             tab: null, q: '', tipo: 'todos', area: 'todas', estado: 'todos' };

// ─── Permisos (solo interfaz; la regla está en la base) ─────
const sgdRol = () => SC.user?.role;
function sgdGestiona() { return sgdRol() === 'superadmin' || (typeof esLiderHSEQ === 'function' && esLiderHSEQ()); }
function sgdAprueba()  { return ['gerencia', 'superadmin'].includes(sgdRol()); }
function sgdLeeTodo()  { return sgdGestiona() || ['gerencia', 'analista_rrhh', 'lider_rrhh'].includes(sgdRol())
    || (typeof scNivel === 'function' && scNivel('sig') === 'leer'); }   // p. ej. líder PESV
function sgdPuedeVer() { return !!SC.user; }
window.sgdPuedeVer = sgdPuedeVer;

const sgdTipo   = k => SGD_TIPOS.find(t => t.k === k) || SGD_TIPOS[SGD_TIPOS.length - 1];
const sgdEstado = k => SGD_ESTADOS.find(s => s.k === k) || SGD_ESTADOS[0];
const sgdArea   = id => (SC.areas || []).find(a => String(a.id) === String(id))?.name || (id ? 'Área ' + id : 'Toda la compañía');
const sgdE      = s => VZ.esc(s);
const sgdFecha  = f => f ? new Date(f).toLocaleDateString('es-CO', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
const sgdFechaHora = f => f ? new Date(f).toLocaleString('es-CO', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
const sgdChip   = k => { const s = sgdEstado(k); return `<span class="vz-chip c-${s.c}">${s.icon} ${s.t}</span>`; };
const sgdMiId   = () => SC.user?.id || null;

// Versiones de un documento (más reciente primero)
const sgdVersDoc   = id => SGD.vers.filter(v => v.doc_id === id).sort((a, b) => b.numero - a.numero);
const sgdEnCurso   = id => SGD.vers.find(v => v.doc_id === id && ['creacion', 'revision', 'aprobacion', 'aprobado'].includes(v.estado));
const sgdPublicada = d => SGD.vers.find(v => v.id === d.version_publicada_id) || null;
function sgdProxRevision(d) {
  if (!d.publicado_at) return null;
  const f = new Date(d.publicado_at); f.setMonth(f.getMonth() + (Number(d.frecuencia_meses) || 12));
  return f;
}
const sgdVencido = d => { const f = sgdProxRevision(d); return !!f && f < new Date() && !sgdEnCurso(d.id); };

// ─── Menú ────────────────────────────────────────────────────
function agregarNavSGD(nav, conSeparador = false) {
  if (!SC.user || typeof addNavItem !== 'function') return;
  if (conSeparador) addNavSep(nav, 'SISTEMA DE GESTIÓN');
  addNavItem(nav, '🗂', sgdLeeTodo() ? 'Gestión documental SIG' : 'Documentos del SIG', 'sgd');
  sgdActualizarBadge();
}
window.agregarNavSGD = agregarNavSGD;

async function sgdActualizarBadge() {
  const n = await sbFetch('rpc/gd_mis_pendientes', 'POST', {});
  const item = document.querySelector('.nav-item[data-view="sgd"]');
  if (!item) return;
  item.querySelector('.sgd-badge')?.remove();
  if (typeof n === 'number' && n > 0) {
    item.insertAdjacentHTML('beforeend', `<span class="sgd-badge" title="Pendientes del flujo documental" style="margin-left:auto;background:#dc2626;color:#fff;border-radius:99px;font-size:10px;font-weight:700;padding:1px 7px">${n}</span>`);
  }
}

// ─── Carga ───────────────────────────────────────────────────
async function sgdCargar() {
  const [docs, vers, lect] = await Promise.all([
    sbFetch('gd_documentos', 'GET', null, '?select=*&order=codigo.asc'),
    sbFetch('gd_versiones', 'GET', null, '?select=*&order=doc_id.asc,numero.desc'),
    sgdLeeTodo() ? sbFetch('gd_lectores', 'GET', null, '?select=*') : Promise.resolve([]),
  ]);
  SGD.cargado = true;
  if (docs === null || vers === null) { SGD.error = 'tabla'; return; }
  SGD.error = null; SGD.docs = docs; SGD.vers = vers; SGD.lectores = lect || [];
  if (sgdLeeTodo() && SGD.lideres === null) SGD.lideres = (await sbFetch('rpc/gd_lideres', 'POST', {})) || [];
}

// ─── Pendientes del usuario ──────────────────────────────────
function sgdMisPendientes() {
  const yo = sgdMiId();
  return SGD.vers.filter(v =>
       (v.estado === 'revision' && (v.revisor_user === yo || sgdRol() === 'superadmin'))
    || (v.estado === 'aprobacion' && sgdAprueba())
    || (v.estado === 'aprobado' && sgdGestiona())
    || (v.estado === 'creacion' && sgdGestiona()));
}

// ═══════════════════════════════════════════════════════════════
// RENDER
// ═══════════════════════════════════════════════════════════════
function sgdTabs() {
  const t = [];
  if (sgdLeeTodo()) t.push({ k: 'maestro', t: '📋 Listado maestro' });
  const pend = sgdMisPendientes().length;
  if (pend || sgdGestiona() || sgdAprueba() || SGD.vers.some(v => v.revisor_user === sgdMiId()))
    t.push({ k: 'pendientes', t: '⏳ Mis pendientes', n: pend });
  if (sgdLeeTodo()) t.push({ k: 'flujo', t: '▦ Flujo' });
  t.push({ k: 'publicados', t: '📖 Publicados' });
  if (sgdGestiona()) t.push({ k: 'correos', t: '✉️ Correos' });
  return t;
}

function sgdEstilos() {
  if (document.getElementById('sgd-css')) return;
  const s = document.createElement('style'); s.id = 'sgd-css';
  s.textContent = `#sgd-root .vz-chip, #modal-sgd .vz-chip { white-space: nowrap; }
    #sgd-body .vz-kanban { grid-auto-columns: minmax(190px, 1fr); }
    #sgd-body { min-width: 0; max-width: 100%; }`;
  document.head.appendChild(s);
}

async function renderSGD(tab) {
  const root = document.getElementById('sgd-root');
  if (!root) return;
  sgdEstilos();
  const recargar = tab === 'recargar';
  if (tab && !recargar) SGD.tab = tab;
  if (!SGD.cargado || recargar) {
    if (!SGD.cargado) root.innerHTML = '<div class="text-muted text-sm" style="padding:30px">Cargando documentos…</div>';
    await sgdCargar();
  }
  if (SGD.error) {
    root.innerHTML = VZ.empty('No se pudo cargar la gestión documental. Si es la primera vez, falta aplicar supabase_gestion_documental.sql en Supabase.');
    return;
  }
  const tabs = sgdTabs();
  if (!tabs.some(t => t.k === SGD.tab)) SGD.tab = tabs[0].k;
  const acciones = document.getElementById('topbar-actions');
  if (acciones && SC.currentView === 'sgd') {
    acciones.innerHTML = sgdGestiona() ? `<button class="btn btn-primary btn-sm" onclick="sgdNuevoDoc()">+ Nuevo documento</button>` : '';
  }
  root.innerHTML = `
    <div class="vz-pills" style="margin-bottom:16px">${tabs.map(t =>
      `<button class="vz-pill ${SGD.tab === t.k ? 'on' : ''}" onclick="renderSGD('${t.k}')">${t.t}${t.n ? ` <span class="n" style="background:#dc2626;color:#fff;border-radius:99px;padding:0 6px;opacity:1">${t.n}</span>` : ''}</button>`).join('')}
      <span style="flex:1"></span>
      <button class="vz-pill" onclick="renderSGD('recargar')" title="Actualizar">⟳</button></div>
    <div id="sgd-body"></div>`;
  const el = document.getElementById('sgd-body');
  if (SGD.tab === 'maestro') sgdMaestro(el);
  else if (SGD.tab === 'pendientes') sgdPendientes(el);
  else if (SGD.tab === 'flujo') sgdFlujo(el);
  else if (SGD.tab === 'correos') sgdCorreos(el);
  else sgdPublicados(el);
}
window.renderSGD = renderSGD;

// ─── Listado maestro ─────────────────────────────────────────
function sgdFiltrar(docs) {
  let r = docs;
  if (SGD.tipo !== 'todos') r = r.filter(d => d.tipo === SGD.tipo);
  if (SGD.area !== 'todas') r = r.filter(d => String(d.area_id || '') === SGD.area);
  if (SGD.estado !== 'todos') {
    r = r.filter(d => {
      const c = sgdEnCurso(d.id);
      if (SGD.estado === 'vencido') return sgdVencido(d);
      if (SGD.estado === 'sin_publicar') return !d.version_publicada_id;
      if (SGD.estado === 'publicado') return !!d.version_publicada_id && !c;
      return c?.estado === SGD.estado;
    });
  }
  if (SGD.q) {
    const q = SGD.q.toLowerCase();
    r = r.filter(d => `${d.codigo} ${d.nombre} ${d.descripcion || ''} ${sgdArea(d.area_id)}`.toLowerCase().includes(q));
  }
  return r;
}

function sgdFiltrosHTML() {
  const areas = [...new Set(SGD.docs.map(d => String(d.area_id || '')))].filter(Boolean);
  return `<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:12px">
    <input class="form-input" id="sgd-q" style="width:230px;padding:6px 10px" placeholder="🔍 Código, nombre o área" value="${sgdE(SGD.q)}" oninput="sgdBuscar(this.value)">
    <select class="form-select" style="width:auto;padding:6px 10px" onchange="SGD.tipo=this.value;renderSGD()">
      <option value="todos">Todos los tipos</option>${SGD_TIPOS.map(t => `<option value="${t.k}" ${SGD.tipo === t.k ? 'selected' : ''}>${t.icon} ${t.t}</option>`).join('')}</select>
    <select class="form-select" style="width:auto;padding:6px 10px" onchange="SGD.area=this.value;renderSGD()">
      <option value="todas">Todas las áreas</option>${areas.map(a => `<option value="${sgdE(a)}" ${SGD.area === a ? 'selected' : ''}>${sgdE(sgdArea(a))}</option>`).join('')}</select>
    <select class="form-select" style="width:auto;padding:6px 10px" onchange="SGD.estado=this.value;renderSGD()">
      ${[['todos', 'Todos los estados'], ['publicado', 'Publicados al día'], ['sin_publicar', 'Sin publicar aún'], ['creacion', 'En creación'],
         ['revision', 'En revisión'], ['aprobacion', 'En aprobación'], ['aprobado', 'Aprobados por publicar'], ['vencido', 'Revisión vencida']]
        .map(([k, t]) => `<option value="${k}" ${SGD.estado === k ? 'selected' : ''}>${t}</option>`).join('')}</select>
  </div>`;
}
function sgdBuscar(v) {
  SGD.q = v; clearTimeout(SGD.qT);
  SGD.qT = setTimeout(() => { renderSGD(); const i = document.getElementById('sgd-q'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 300);
}
window.sgdBuscar = sgdBuscar;

function sgdLecturaTxt(d) {
  if (d.visible_colaboradores) return '👥 Todo el personal';
  if (d.lectura_todos_lideres) return '🧑‍💼 Todos los líderes';
  const n = SGD.lectores.filter(l => l.doc_id === d.id).length;
  return n ? `🔑 ${n} líder${n === 1 ? '' : 'es'}` : '🔒 Solo SIG';
}

function sgdMaestro(el) {
  const total = SGD.docs.length;
  const publicados = SGD.docs.filter(d => d.version_publicada_id).length;
  const enCurso = SGD.vers.filter(v => ['creacion', 'revision', 'aprobacion', 'aprobado'].includes(v.estado));
  const vencidos = SGD.docs.filter(sgdVencido).length;
  const kpis = `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin-bottom:16px">
    ${VZ.kpi({ label: 'Documentos', value: total, icon: '🗂', tone: 'navy', sub: 'en el listado maestro' })}
    ${VZ.kpi({ label: 'Publicados', value: publicados, icon: '📢', tone: 'green', sub: total ? Math.round(publicados * 100 / total) + '% del total' : '' })}
    ${VZ.kpi({ label: 'En flujo', value: enCurso.length, icon: '🔄', tone: 'amber',
               sub: ['revision', 'aprobacion', 'aprobado'].map(k => enCurso.filter(v => v.estado === k).length + ' ' + sgdEstado(k).t.toLowerCase()).join(' · ') })}
    ${VZ.kpi({ label: 'Revisión vencida', value: vencidos, icon: '⏰', tone: vencidos ? 'red' : 'slate', sub: 'según su frecuencia de revisión',
               onclick: vencidos ? "SGD.estado='vencido';renderSGD()" : '' })}
  </div>`;
  if (!total) {
    el.innerHTML = kpis + VZ.empty(sgdGestiona() ? 'Aún no hay documentos. Usa "+ Nuevo documento" para cargar el primero.' : 'Aún no hay documentos en el listado maestro.');
    return;
  }
  const docs = sgdFiltrar(SGD.docs);
  el.innerHTML = kpis + sgdFiltrosHTML() + (docs.length ? `
    <div class="glass-card" style="overflow:auto"><table class="data-table" style="width:100%;font-size:12.5px">
      <thead><tr><th>Código</th><th>Documento</th><th>Área</th><th>Vigente</th><th>En curso</th><th>Próx. revisión</th><th>Lectura</th><th></th></tr></thead>
      <tbody>${docs.map(d => {
        const t = sgdTipo(d.tipo), c = sgdEnCurso(d.id), pr = sgdProxRevision(d), venc = sgdVencido(d), p = sgdPublicada(d);
        return `<tr style="cursor:pointer" onclick="sgdVerDoc('${sgdE(d.id)}')">
          <td style="font-weight:700;color:${t.c};white-space:nowrap">${sgdE(d.codigo)}</td>
          <td><div style="font-weight:600;color:var(--navy)">${sgdE(d.nombre)}</div><div class="text-xs text-muted">${t.icon} ${sgdE(t.t)}</div></td>
          <td class="text-xs">${sgdE(sgdArea(d.area_id))}</td>
          <td>${d.version_publicada ? `<span class="vz-chip c-green">v${d.version_publicada}</span><div class="text-xs text-muted">${sgdFecha(d.publicado_at)}</div>` : '<span class="text-xs text-muted">Sin publicar</span>'}</td>
          <td>${c ? sgdChip(c.estado) + `<div class="text-xs text-muted">v${c.numero}${c.estado === 'revision' && c.revisor_nombre ? ' · ' + sgdE(c.revisor_nombre) : ''}</div>` : '<span class="text-xs text-muted">—</span>'}</td>
          <td class="text-xs" style="white-space:nowrap">${pr ? (venc ? `<span class="vz-chip c-red">⏰ ${sgdFecha(pr)}</span>` : sgdFecha(pr)) : '—'}</td>
          <td class="text-xs" style="white-space:nowrap">${sgdLecturaTxt(d)}</td>
          <td onclick="event.stopPropagation()" style="white-space:nowrap">
            ${p?.archivo_ruta ? `<button class="btn btn-ghost btn-sm" title="Ver versión vigente" onclick="sgdAbrir('${sgdE(p.archivo_ruta)}')">👁️</button>` : ''}
            <button class="btn btn-ghost btn-sm" onclick="sgdVerDoc('${sgdE(d.id)}')">Detalle</button></td>
        </tr>`;
      }).join('')}</tbody></table></div>` : VZ.empty('Ningún documento coincide con los filtros.'));
}

// ─── Pendientes ──────────────────────────────────────────────
function sgdPendientes(el) {
  const lista = sgdMisPendientes();
  if (!lista.length) { el.innerHTML = VZ.empty('No tienes documentos pendientes por revisar, aprobar o publicar. 🎉'); return; }
  const grupos = [
    { k: 'revision',   t: '🔍 Para revisar', d: 'Te asignaron la revisión. Confírmala para que pase a Gerencia o devuélvela con observaciones.' },
    { k: 'aprobacion', t: '🏛 Para aprobar (Gerencia)', d: 'Ya fueron revisados. Al aprobarlos, HSEQ puede publicarlos.' },
    { k: 'aprobado',   t: '📢 Listos para publicar', d: 'Aprobados por Gerencia. Al publicarlos, la versión anterior queda obsoleta.' },
    { k: 'creacion',   t: '✏️ En creación o devueltos', d: 'Completa el archivo y envíalos a revisión.' },
  ];
  el.innerHTML = grupos.map(g => {
    const vs = lista.filter(v => v.estado === g.k);
    if (!vs.length) return '';
    return `<div style="margin-bottom:20px"><div style="font-weight:700;color:var(--navy);font-size:14px">${g.t} <span class="text-xs text-muted">(${vs.length})</span></div>
      <div class="text-xs text-muted" style="margin-bottom:8px">${g.d}</div>
      <div class="vz-doc-grid">${vs.map(sgdTarjetaVersion).join('')}</div></div>`;
  }).join('');
}

function sgdTarjetaVersion(v) {
  const d = SGD.docs.find(x => x.id === v.doc_id) || { codigo: '?', nombre: 'Documento', tipo: 'otro' };
  const t = sgdTipo(d.tipo);
  return `<div class="vz-doc" style="--doc-c:${t.c}">
    <div class="vz-doc-ico">${t.icon}</div>
    <div style="flex:1;min-width:0">
      <div class="text-xs" style="font-weight:700;color:${t.c}">${sgdE(d.codigo)} · v${v.numero}</div>
      <div style="font-weight:700;font-size:13px;color:var(--navy);line-height:1.3;cursor:pointer" onclick="sgdVerDoc('${sgdE(v.doc_id)}')">${sgdE(d.nombre)}</div>
      <div class="text-xs text-muted" style="margin-top:2px">${sgdE(sgdArea(d.area_id))}${v.revisor_nombre ? ' · Revisa: ' + sgdE(v.revisor_nombre) : ''}</div>
      ${v.descripcion_cambio ? `<div class="text-xs" style="margin-top:4px">📝 ${sgdE(v.descripcion_cambio)}</div>` : ''}
      ${v.ultimo_comentario && v.estado === 'creacion' && v.devoluciones ? `<div class="text-xs" style="margin-top:4px;background:#fef3c7;padding:4px 6px;border-radius:6px">↩️ Devuelto: ${sgdE(v.ultimo_comentario)}</div>` : ''}
      <div class="vz-card-meta">${sgdChip(v.estado)}${v.devoluciones ? `<span class="vz-chip c-orange">${v.devoluciones} devolución${v.devoluciones === 1 ? '' : 'es'}</span>` : ''}</div>
      <div class="vz-card-actions" style="justify-content:flex-start;flex-wrap:wrap">${sgdAccionesVersion(v)}</div>
    </div></div>`;
}

// Botones según el estado y el rol
function sgdAccionesVersion(v) {
  const b = [], id = sgdE(v.id), yo = sgdMiId();
  if (v.archivo_ruta) b.push(`<button class="btn btn-ghost btn-sm" onclick="sgdAbrir('${sgdE(v.archivo_ruta)}')">👁️ Ver</button>`);
  if (v.estado === 'creacion' && sgdGestiona()) {
    b.push(`<button class="btn btn-ghost btn-sm" onclick="sgdEditarVersion('${id}')">✏️ Editar</button>`);
    b.push(`<button class="btn btn-primary btn-sm" onclick="sgdEnviarRevision('${id}')">📤 Enviar a revisión</button>`);
    b.push(`<button class="btn btn-ghost btn-sm" title="Descartar este borrador" onclick="sgdDescartarVersion('${id}')">🗑</button>`);
  }
  if (v.estado === 'revision' && (v.revisor_user === yo || sgdRol() === 'superadmin')) {
    b.push(`<button class="btn btn-primary btn-sm" onclick="sgdAccion('${id}','aprobar_revision')">✅ Revisado</button>`);
    b.push(`<button class="btn btn-ghost btn-sm" onclick="sgdAccion('${id}','devolver')">↩️ Devolver</button>`);
  }
  if (v.estado === 'aprobacion' && sgdAprueba()) {
    b.push(`<button class="btn btn-primary btn-sm" onclick="sgdAccion('${id}','aprobar')">🏛 Aprobar</button>`);
    b.push(`<button class="btn btn-ghost btn-sm" onclick="sgdAccion('${id}','devolver')">↩️ Devolver</button>`);
  }
  if (v.estado === 'aprobado' && sgdGestiona()) {
    b.push(`<button class="btn btn-primary btn-sm" onclick="sgdAccion('${id}','publicar')">📢 Publicar</button>`);
    b.push(`<button class="btn btn-ghost btn-sm" onclick="sgdAccion('${id}','devolver')">↩️ Devolver</button>`);
  }
  return b.join(' ');
}

// ─── Flujo (kanban de solo lectura) ──────────────────────────
function sgdFlujo(el) {
  const actuales = SGD.docs.map(d => sgdEnCurso(d.id) || sgdPublicada(d)).filter(Boolean);
  el.innerHTML = `<div class="text-xs text-muted mb-2">Estado actual de cada documento: la versión en curso o, si no hay ninguna, la publicada. Clic para ver el detalle.</div>` +
    VZ.kanban(SGD_ESTADOS.filter(s => s.k !== 'obsoleto').map(s => ({
      key: s.k, title: s.icon + ' ' + s.t, color: s.c,
      cards: actuales.filter(v => v.estado === s.k).map(v => {
        const d = SGD.docs.find(x => x.id === v.doc_id), t = sgdTipo(d?.tipo);
        return { id: v.id, title: `${d?.codigo || ''} · ${d?.nombre || ''}`, color: t.c,
                 sub: `${t.icon} v${v.numero} · ${sgdArea(d?.area_id)}`,
                 chips: [...(v.revisor_nombre && s.k === 'revision' ? [{ t: '🔍 ' + v.revisor_nombre, c: 'amber' }] : []),
                         ...(d && sgdVencido(d) ? [{ t: '⏰ Revisión vencida', c: 'red' }] : [])],
                 onclick: `sgdVerDoc('${d?.id}')` };
      }) })), { limit: 80 });
}

// ─── Publicados (lo que el usuario puede leer) ───────────────
function sgdPublicados(el) {
  const base = SGD.docs.filter(d => d.version_publicada_id && sgdPublicada(d));
  const docs = sgdFiltrar(base);
  const filtros = `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px">
    <input class="form-input" id="sgd-q" style="width:260px;padding:6px 10px" placeholder="🔍 Buscar documento" value="${sgdE(SGD.q)}" oninput="sgdBuscar(this.value)">
    <div class="vz-pills"><button class="vz-pill ${SGD.tipo === 'todos' ? 'on' : ''}" onclick="SGD.tipo='todos';renderSGD()">Todos</button>
      ${SGD_TIPOS.filter(t => base.some(d => d.tipo === t.k)).map(t =>
        `<button class="vz-pill ${SGD.tipo === t.k ? 'on' : ''}" onclick="SGD.tipo='${t.k}';renderSGD()">${t.icon} ${sgdE(t.t)}</button>`).join('')}</div></div>`;
  if (!docs.length) {
    el.innerHTML = filtros + VZ.empty(base.length ? 'Ningún documento coincide con la búsqueda.'
      : 'Aún no tienes documentos publicados para consultar. HSEQ te dará acceso a los que te correspondan.');
    return;
  }
  const grupos = SGD_TIPOS.filter(t => docs.some(d => d.tipo === t.k));
  el.innerHTML = filtros + grupos.map(t => `
    <div style="margin-bottom:18px"><div style="font-weight:700;color:var(--navy);font-size:13px;margin-bottom:8px">${t.icon} ${sgdE(t.t)} <span class="text-xs text-muted">(${docs.filter(d => d.tipo === t.k).length})</span></div>
    <div class="vz-doc-grid">${docs.filter(d => d.tipo === t.k).map(d => {
      const p = sgdPublicada(d);
      return `<div class="vz-doc" style="--doc-c:${t.c}">
        <div class="vz-doc-ico">${t.icon}</div>
        <div style="flex:1;min-width:0">
          <div class="text-xs" style="font-weight:700;color:${t.c}">${sgdE(d.codigo)} · v${d.version_publicada}</div>
          <div style="font-weight:700;font-size:13px;color:var(--navy);line-height:1.3">${sgdE(d.nombre)}</div>
          <div class="text-xs text-muted" style="margin-top:2px">${sgdE(sgdArea(d.area_id))} · Publicado ${sgdFecha(d.publicado_at)}</div>
          ${d.descripcion ? `<div class="text-xs" style="margin-top:4px">${sgdE(d.descripcion)}</div>` : ''}
          <div class="vz-card-actions" style="justify-content:flex-start">
            ${p?.archivo_ruta ? `<button class="btn btn-primary btn-sm" onclick="sgdAbrir('${sgdE(p.archivo_ruta)}')">👁️ Ver documento</button>` : ''}
            ${sgdLeeTodo() ? `<button class="btn btn-ghost btn-sm" onclick="sgdVerDoc('${sgdE(d.id)}')">Detalle</button>` : ''}
          </div></div></div>`;
    }).join('')}</div></div>`).join('');
}

// ─── Correos (HSEQ) ──────────────────────────────────────────
async function sgdCorreos(el) {
  el.innerHTML = '<div class="text-muted text-sm">Consultando el envío de correos…</div>';
  const e = await sbFetch('rpc/gd_estado_correos', 'POST', {});
  if (!e) { el.innerHTML = VZ.empty('No se pudo consultar el estado de los correos.'); return; }
  const sin = e.lideres_sin_correo || [];
  el.innerHTML = `
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin-bottom:16px">
      ${VZ.kpi({ label: 'En cola', value: e.pendientes, icon: '📨', tone: e.pendientes ? 'amber' : 'slate', sub: 'por enviar' })}
      ${VZ.kpi({ label: 'Enviados (7 días)', value: e.enviados_7d, icon: '✅', tone: 'green', sub: e.ultimo_envio ? 'último: ' + sgdFechaHora(e.ultimo_envio) : 'aún ninguno' })}
      ${VZ.kpi({ label: 'Con error', value: e.errores, icon: '⚠️', tone: e.errores ? 'red' : 'slate', sub: 'tras 5 intentos' })}
      ${VZ.kpi({ label: 'Líderes con correo', value: e.lideres_con_correo, icon: '🧑‍💼', tone: sin.length ? 'amber' : 'green', sub: sin.length ? sin.length + ' sin correo corporativo' : 'todos registrados' })}
    </div>
    <div class="glass-card p-4 mb-3" style="font-size:13px;line-height:1.6">
      <b>¿Qué se envía?</b><br>
      • Cada paso del flujo documental avisa de inmediato a quien le toca: al revisor, a Gerencia, a HSEQ, y a todos los líderes cuando se publica.<br>
      • Los avisos de <b>compromisos del Comité de Líderes</b>, la <b>autoevaluación mensual del PESV</b> y las <b>alertas de KPI</b> también llegan por correo al responsable, al líder del área y a Gerencia.<br>
      • Cada 15 minutos sale un <b>resumen</b> con los cambios de <b>PESV, HSEQ y la documentación</b> al correo corporativo de cada líder${e.cambios_sin_avisar ? ` (hay <b>${e.cambios_sin_avisar}</b> cambio(s) esperando el próximo resumen)` : ''}.
      ${e.ultimo_error ? `<div style="margin-top:8px;background:#fef2f2;color:#b91c1c;padding:8px;border-radius:6px">Último error: ${sgdE(e.ultimo_error)}</div>` : ''}
      <div class="flex gap-2 mt-3" style="flex-wrap:wrap">
        <button class="btn btn-primary btn-sm" onclick="sgdVaciarCola(true)">📤 Enviar pendientes ahora</button>
        ${e.errores ? `<button class="btn btn-ghost btn-sm" onclick="sgdReintentar()">🔁 Reintentar los fallidos</button>` : ''}
      </div>
    </div>
    ${sin.length ? `<div class="glass-card p-4" style="font-size:13px"><b>⚠️ Líderes sin correo corporativo registrado</b> — no recibirán los avisos hasta que se registre en su perfil:
      <div class="vz-card-meta" style="margin-top:8px">${sin.map(n => `<span class="vz-chip c-amber">${sgdE(n)}</span>`).join('')}</div></div>` : ''}`;
}

// Pide a la Edge Function que despache la cola (no bloquea la interfaz)
async function sgdVaciarCola(avisar = false) {
  try {
    if (typeof asegurarSesion === 'function') await asegurarSesion();
    const res = await fetch(`${SB_URL}/functions/v1/correo-enviar`, { method: 'POST', headers: sigHeaders({ 'Content-Type': 'application/json' }), body: '{}' });
    const r = await res.json().catch(() => ({}));
    if (avisar) {
      if (r.motivo) showNotif('⚠️ ' + r.motivo, 'error');
      else if (r.error) showNotif('⚠️ ' + r.error, 'error');
      else showNotif(`✉️ ${r.enviados || 0} correo(s) enviado(s)`);
      if (SGD.tab === 'correos') renderSGD();
    }
  } catch (e) { if (avisar) showNotif('No se pudo contactar el servicio de correo: ' + e.message, 'error'); }
}
async function sgdReintentar() {
  const n = await sbFetch('rpc/gd_reintentar_correos', 'POST', {});
  if (n === null) return;
  showNotif(`🔁 ${n} correo(s) vuelven a la cola`);
  await sgdVaciarCola(true);
}
window.sgdVaciarCola = sgdVaciarCola; window.sgdReintentar = sgdReintentar;

// ═══════════════════════════════════════════════════════════════
// DETALLE DEL DOCUMENTO
// ═══════════════════════════════════════════════════════════════
function sgdModal(titulo, html, ancho = 760) {
  let m = document.getElementById('modal-sgd');
  if (!m) {
    m = document.createElement('div');
    m.className = 'modal-overlay'; m.id = 'modal-sgd';
    m.innerHTML = `<div class="modal" style="width:96vw"><div class="modal-header"><div class="modal-title" id="sgd-modal-titulo"></div>
      <button class="modal-close" onclick="closeModal('modal-sgd')">✕</button></div><div class="modal-body" id="sgd-modal-body" style="max-height:78vh;overflow:auto"></div></div>`;
    document.body.appendChild(m);
  }
  m.querySelector('.modal').style.maxWidth = ancho + 'px';
  document.getElementById('sgd-modal-titulo').textContent = titulo;
  document.getElementById('sgd-modal-body').innerHTML = html;
  openModal('modal-sgd');
}
const sgdModalAbierto = () => !!document.getElementById('modal-sgd')?.classList.contains('open');

const SGD_ACCIONES = {
  crear_documento: 'creó el documento', editar_documento: 'editó los datos del documento', crear_version: 'creó la versión',
  enviar_revision: 'envió a revisión', aprobar_revision: 'confirmó la revisión', aprobar: 'aprobó (Gerencia)',
  publicar: 'publicó', devolver: 'devolvió', obsoleta: 'dejó obsoleta',
};

async function sgdVerDoc(id) {
  const d = SGD.docs.find(x => x.id === id);
  if (!d) return;
  const t = sgdTipo(d.tipo), vers = sgdVersDoc(id), enCurso = sgdEnCurso(id), pr = sgdProxRevision(d);
  const lectores = SGD.lectores.filter(l => l.doc_id === id);
  const nombreLider = uid => (SGD.lideres || []).find(l => l.user_id === uid)?.nombre || 'Líder';
  const html = `
    <div style="display:flex;gap:14px;align-items:flex-start;margin-bottom:14px">
      <div class="vz-doc-ico" style="--doc-c:${t.c}">${t.icon}</div>
      <div style="flex:1">
        <div style="font-weight:700;color:${t.c};font-size:12px">${sgdE(d.codigo)} · ${sgdE(t.t)}</div>
        <div style="font-weight:700;font-size:16px;color:var(--navy)">${sgdE(d.nombre)}</div>
        <div class="text-xs text-muted">${sgdE(sgdArea(d.area_id))} · Revisión cada ${Number(d.frecuencia_meses) || 12} meses${pr ? ' · próxima ' + sgdFecha(pr) : ''}</div>
        ${d.descripcion ? `<div class="text-sm" style="margin-top:6px">${sgdE(d.descripcion)}</div>` : ''}
      </div>
      ${sgdGestiona() ? `<div style="display:flex;flex-direction:column;gap:6px">
        <button class="btn btn-ghost btn-sm" onclick="sgdEditarDoc('${sgdE(id)}')">✏️ Datos</button>
        ${!enCurso ? `<button class="btn btn-primary btn-sm" onclick="sgdNuevaVersion('${sgdE(id)}')">＋ Nueva versión</button>` : ''}
        ${!vers.some(v => ['publicado', 'obsoleto'].includes(v.estado)) ? `<button class="btn btn-ghost btn-sm" onclick="sgdEliminarDoc('${sgdE(id)}')">🗑 Eliminar</button>` : ''}
      </div>` : ''}
    </div>

    <div style="font-weight:700;color:var(--navy);margin:8px 0">🗃 Versiones</div>
    <div class="glass-card" style="overflow:auto;margin-bottom:14px"><table class="data-table" style="width:100%;font-size:12px">
      <thead><tr><th>Versión</th><th>Estado</th><th>Cambios</th><th>Revisó</th><th>Aprobó</th><th>Publicada</th><th></th></tr></thead>
      <tbody>${vers.length ? vers.map(v => `<tr>
        <td style="font-weight:700">v${v.numero}</td>
        <td>${sgdChip(v.estado)}${v.devoluciones ? `<div class="text-xs text-muted">${v.devoluciones} devolución(es)</div>` : ''}</td>
        <td class="text-xs">${sgdE(v.descripcion_cambio || '—')}${v.archivo_nombre ? `<div class="text-muted">📎 ${sgdE(v.archivo_nombre)}</div>` : '<div style="color:#b45309">Sin archivo</div>'}</td>
        <td class="text-xs">${v.revisor_nombre ? sgdE(v.revisor_nombre) + (v.revisado_at ? '<br>' + sgdFecha(v.revisado_at) : '<br><i>pendiente</i>') : '—'}</td>
        <td class="text-xs">${v.aprobador_nombre ? sgdE(v.aprobador_nombre) + '<br>' + sgdFecha(v.aprobado_at) : '—'}</td>
        <td class="text-xs">${v.publicado_at ? sgdFecha(v.publicado_at) + (v.obsoleto_at ? `<br><span style="color:#b91c1c">obsoleta ${sgdFecha(v.obsoleto_at)}</span>` : '') : '—'}</td>
        <td style="white-space:nowrap">${sgdAccionesVersion(v)}</td></tr>`).join('') : '<tr><td colspan="7" class="text-muted">Sin versiones</td></tr>'}</tbody></table></div>

    ${sgdLeeTodo() ? `
    <div style="font-weight:700;color:var(--navy);margin:8px 0">🔑 ¿Quién puede leer la versión publicada?</div>
    <div class="glass-card p-3 mb-3" style="font-size:13px">
      <div class="text-xs text-muted mb-2">HSEQ, Gerencia y Recursos Humanos siempre la ven. Además:</div>
      <label style="display:flex;gap:8px;align-items:center;margin-bottom:6px"><input type="checkbox" ${d.visible_colaboradores ? 'checked' : ''} ${sgdGestiona() ? '' : 'disabled'}
        onchange="sgdCambiarLectura('${sgdE(id)}','visible_colaboradores',this.checked)"> 👥 Todo el personal (lo ven en "Documentos del SIG")</label>
      <label style="display:flex;gap:8px;align-items:center;margin-bottom:10px"><input type="checkbox" ${d.lectura_todos_lideres ? 'checked' : ''} ${sgdGestiona() ? '' : 'disabled'}
        onchange="sgdCambiarLectura('${sgdE(id)}','lectura_todos_lideres',this.checked)"> 🧑‍💼 Todos los líderes</label>
      <div class="text-xs" style="font-weight:600;margin-bottom:6px">Líderes autorizados uno a uno</div>
      <div class="vz-card-meta" style="margin-bottom:8px">${lectores.length ? lectores.map(l => `<span class="vz-chip c-blue">${sgdE(nombreLider(l.user_id))}${sgdGestiona()
        ? ` <a href="#" style="margin-left:4px;color:inherit" title="Quitar" onclick="event.preventDefault();sgdQuitarLector('${sgdE(id)}','${sgdE(l.user_id)}')">✕</a>` : ''}</span>`).join('') : '<span class="text-xs text-muted">Ninguno</span>'}</div>
      ${sgdGestiona() ? `<div class="flex gap-2"><select class="form-select" id="sgd-lector" style="flex:1;padding:6px 10px">
          <option value="">Elegir líder…</option>${(SGD.lideres || []).filter(l => !lectores.some(x => x.user_id === l.user_id)).map(l =>
            `<option value="${sgdE(l.user_id)}">${sgdE(l.nombre)}${l.areas?.length ? ' — ' + sgdE(l.areas.join(', ')) : ''}</option>`).join('')}</select>
        <button class="btn btn-primary btn-sm" onclick="sgdAgregarLector('${sgdE(id)}')">Autorizar</button></div>` : ''}
    </div>` : ''}

    <div style="font-weight:700;color:var(--navy);margin:8px 0">🕓 Historial</div>
    <div id="sgd-historial" class="text-xs text-muted">Cargando…</div>`;
  sgdModal(`🗂 ${d.codigo}`, html, 920);
  const h = await sbFetch('gd_historial', 'GET', null, `?doc_id=eq.${encodeURIComponent(id)}&select=*&order=fecha.desc,id.desc&limit=100`);
  const box = document.getElementById('sgd-historial');
  if (!box) return;
  box.innerHTML = (h || []).length ? `<div style="border-left:2px solid #e2e8f0;padding-left:12px">${h.map(x => `
    <div style="margin-bottom:8px;color:var(--text)">
      <span class="text-muted">${sgdFechaHora(x.fecha)}</span> · <b>${sgdE(x.usuario_nombre || '')}</b> ${sgdE(SGD_ACCIONES[x.accion] || x.accion)}${x.numero ? ` <b>v${x.numero}</b>` : ''}
      ${x.a_estado ? ' → ' + sgdChip(x.a_estado) : ''}
      ${x.comentario ? `<div class="text-muted" style="margin-top:2px">“${sgdE(x.comentario)}”</div>` : ''}</div>`).join('')}</div>` : 'Sin movimientos registrados.';
}
window.sgdVerDoc = sgdVerDoc;

// ═══════════════════════════════════════════════════════════════
// FORMULARIOS Y ACCIONES
// ═══════════════════════════════════════════════════════════════
const SGD_ACEPTA = '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg,.vsdx,.bpmn';
function sgdFormDoc(d = {}) {
  const areas = SC.areas || [];
  return `
    <div class="form-row">
      <div class="form-group" style="flex:0 0 34%"><label class="form-label">Código *</label><input class="form-input" id="gd-codigo" placeholder="HSEQ-PR-01" value="${sgdE(d.codigo || '')}"></div>
      <div class="form-group"><label class="form-label">Nombre *</label><input class="form-input" id="gd-nombre" value="${sgdE(d.nombre || '')}"></div></div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Tipo</label><select class="form-select" id="gd-tipo">${SGD_TIPOS.map(t => `<option value="${t.k}" ${t.k === (d.tipo || 'procedimiento') ? 'selected' : ''}>${t.icon} ${sgdE(t.t)}</option>`).join('')}</select></div>
      <div class="form-group"><label class="form-label">Proceso / área dueña</label><select class="form-select" id="gd-area">
        <option value="">Toda la compañía</option>${areas.map(a => `<option value="${sgdE(a.id)}" ${String(a.id) === String(d.area_id ?? '') ? 'selected' : ''}>${sgdE(a.name)}</option>`).join('')}</select></div>
      <div class="form-group" style="flex:0 0 22%"><label class="form-label">Revisar cada</label><select class="form-select" id="gd-frec">
        ${[6, 12, 24, 36].map(m => `<option value="${m}" ${m === (Number(d.frecuencia_meses) || 12) ? 'selected' : ''}>${m} meses</option>`).join('')}</select></div></div>
    <div class="form-group"><label class="form-label">Objetivo / alcance</label><textarea class="form-textarea" id="gd-desc" rows="2">${sgdE(d.descripcion || '')}</textarea></div>
    <div style="display:flex;gap:18px;flex-wrap:wrap;font-size:13px;margin-bottom:6px">
      <label style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="gd-colab" ${d.visible_colaboradores ? 'checked' : ''}> 👥 Visible para todo el personal</label>
      <label style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="gd-lideres" ${d.lectura_todos_lideres ? 'checked' : ''}> 🧑‍💼 Lectura para todos los líderes</label></div>`;
}
function sgdFormArchivo(txtCambio = '') {
  return `
    <div class="form-group"><label class="form-label">Archivo * <span class="text-muted" style="font-weight:400">· máx. 25 MB</span></label>
      <input type="file" class="form-input" id="gd-file" accept="${SGD_ACEPTA}"></div>
    <div class="form-group"><label class="form-label">Descripción del cambio</label><input class="form-input" id="gd-cambio" value="${sgdE(txtCambio)}" placeholder="Qué cambió frente a la versión anterior"></div>`;
}

function sgdNuevoDoc() {
  if (!sgdGestiona()) return;
  sgdModal('🗂 Nuevo documento', sgdFormDoc() + '<hr style="margin:12px 0;border:0;border-top:1px solid #e2e8f0"><div style="font-weight:700;color:var(--navy);margin-bottom:6px">Versión 1</div>'
    + sgdFormArchivo('Emisión inicial') + `
    <div class="flex gap-3 mt-2"><button class="btn btn-ghost" style="flex:1" onclick="closeModal('modal-sgd')">Cancelar</button>
      <button class="btn btn-primary" style="flex:1" id="gd-btn" onclick="sgdGuardarNuevo()">💾 Crear documento</button></div>`, 720);
}
window.sgdNuevoDoc = sgdNuevoDoc;

function sgdLeerFormDoc() {
  const codigo = document.getElementById('gd-codigo').value.trim().toUpperCase();
  const nombre = document.getElementById('gd-nombre').value.trim();
  if (!codigo || !nombre) { showNotif('Escribe el código y el nombre del documento', 'error'); return null; }
  return { codigo, nombre, tipo: document.getElementById('gd-tipo').value, area_id: document.getElementById('gd-area').value || null,
           frecuencia_meses: Number(document.getElementById('gd-frec').value) || 12, descripcion: document.getElementById('gd-desc').value.trim(),
           visible_colaboradores: document.getElementById('gd-colab').checked, lectura_todos_lideres: document.getElementById('gd-lideres').checked };
}
// undefined = error (ya avisado); null = sin archivo
function sgdLeerArchivo(obligatorio) {
  const f = document.getElementById('gd-file')?.files?.[0];
  if (!f && obligatorio) { showNotif('Adjunta el archivo del documento', 'error'); return undefined; }
  if (f && f.size > SGD_MAX_BYTES) { showNotif('⛔ El archivo supera 25 MB', 'error'); return undefined; }
  return f || null;
}
function sgdBoton(txt) {
  const b = document.getElementById('gd-btn'); if (!b) return;
  if (txt) { b.dataset.t = b.dataset.t || b.textContent; b.textContent = txt; b.disabled = true; }
  else { if (b.dataset.t) b.textContent = b.dataset.t; b.disabled = false; }
}

async function sgdGuardarNuevo() {
  const datos = sgdLeerFormDoc(); if (!datos) return;
  if (SGD.docs.some(d => String(d.codigo).toUpperCase() === datos.codigo)) { showNotif('Ya existe un documento con ese código', 'error'); return; }
  const file = sgdLeerArchivo(true); if (file === undefined) return;
  const cambio = document.getElementById('gd-cambio').value.trim() || 'Emisión inicial';
  sgdBoton('⏳ Guardando…');
  const docId = 'gd' + Date.now() + Math.random().toString(36).slice(2, 6);
  const r = await sbFetch('gd_documentos', 'POST', { id: docId, ...datos }, '', { Prefer: 'return=minimal' });
  if (r === null) { sgdBoton(); return; }
  const ok = await sgdCrearVersion(docId, file, cambio);
  showNotif(ok ? '🗂 Documento creado en "Creación". Envíalo a revisión cuando esté listo.' : '⚠️ El documento se creó, pero la versión no. Ábrelo y crea la versión.', ok ? 'success' : 'error');
  await renderSGD('recargar');
  sgdVerDoc(docId);
}
window.sgdGuardarNuevo = sgdGuardarNuevo;

// Crea la versión en "creación" y sube su archivo
async function sgdCrearVersion(docId, file, cambio) {
  const verId = 'gv' + Date.now() + Math.random().toString(36).slice(2, 6);
  const v = await sbFetch('gd_versiones', 'POST', { id: verId, doc_id: docId, descripcion_cambio: cambio }, '', { Prefer: 'return=minimal' });
  if (v === null) return false;
  return file ? await sgdSubirArchivo(docId, verId, file) : true;
}
async function sgdSubirArchivo(docId, verId, file, anterior = null) {
  const seguro = typeof sigNombreSeguro === 'function' ? sigNombreSeguro(file.name) : file.name.replace(/[^\w.-]/g, '_');
  const ruta = `${docId}/${verId}/${Date.now()}_${seguro}`;
  try {
    if (typeof asegurarSesion === 'function') await asegurarSesion();
    const res = await fetch(`${SB_URL}/storage/v1/object/sgd/${ruta}`, { method: 'POST', headers: sigHeaders({ 'Content-Type': file.type || 'application/octet-stream' }), body: file });
    if (!res.ok) throw new Error(res.status === 413 ? 'supera 25 MB' : `error ${res.status}`);
  } catch (e) { showNotif('No se pudo subir el archivo: ' + e.message, 'error'); return false; }
  const r = await sbFetch('gd_versiones', 'PATCH', { archivo_ruta: ruta, archivo_nombre: file.name, archivo_tamano: file.size }, `?id=eq.${encodeURIComponent(verId)}`);
  if (r === null) { sgdBorrarArchivo(ruta); return false; }
  if (anterior && anterior !== ruta) sgdBorrarArchivo(anterior);
  return true;
}
async function sgdBorrarArchivo(ruta) {
  try { await fetch(`${SB_URL}/storage/v1/object/sgd/${ruta}`, { method: 'DELETE', headers: sigHeaders() }); } catch (e) { /* queda sin referencia */ }
}

async function sgdAbrir(ruta) {
  const w = window.open('', '_blank');   // abrir en el clic para que no la bloqueen
  try {
    if (typeof asegurarSesion === 'function') await asegurarSesion();
    const res = await fetch(`${SB_URL}/storage/v1/object/sign/sgd/${ruta}`, { method: 'POST', headers: sigHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify({ expiresIn: 120 }) });
    const d = await res.json().catch(() => ({}));
    const u = d.signedURL || d.signedUrl;
    if (!res.ok || !u) throw new Error(d.message || `error ${res.status}`);
    const url = /^https?:/.test(u) ? u : `${SB_URL}/storage/v1${u}`;
    if (w) w.location.href = url; else window.location.href = url;
  } catch (e) { if (w) w.close(); showNotif('No se pudo abrir el archivo: ' + e.message, 'error'); }
}
window.sgdAbrir = sgdAbrir;

function sgdEditarDoc(id) {
  const d = SGD.docs.find(x => x.id === id); if (!d || !sgdGestiona()) return;
  sgdModal('✏️ Datos del documento', sgdFormDoc(d) + `
    <div class="flex gap-3 mt-2"><button class="btn btn-ghost" style="flex:1" onclick="sgdVerDoc('${sgdE(id)}')">Volver</button>
      <button class="btn btn-primary" style="flex:1" id="gd-btn" onclick="sgdGuardarDoc('${sgdE(id)}')">💾 Guardar</button></div>`, 720);
}
async function sgdGuardarDoc(id) {
  const datos = sgdLeerFormDoc(); if (!datos) return;
  if (SGD.docs.some(d => d.id !== id && String(d.codigo).toUpperCase() === datos.codigo)) { showNotif('Ya existe otro documento con ese código', 'error'); return; }
  sgdBoton('⏳ Guardando…');
  const r = await sbFetch('gd_documentos', 'PATCH', datos, `?id=eq.${encodeURIComponent(id)}`);
  if (r === null) { sgdBoton(); return; }
  Object.assign(SGD.docs.find(x => x.id === id), datos);
  showNotif('✅ Datos actualizados');
  renderSGD(); sgdVerDoc(id);
}
window.sgdEditarDoc = sgdEditarDoc; window.sgdGuardarDoc = sgdGuardarDoc;

async function sgdEliminarDoc(id) {
  const d = SGD.docs.find(x => x.id === id); if (!d) return;
  if (!confirm(`¿Eliminar "${d.codigo} · ${d.nombre}"? Se puede porque nunca se publicó.`)) return;
  const rutas = SGD.vers.filter(v => v.doc_id === id && v.archivo_ruta).map(v => v.archivo_ruta);
  const r = await sbFetch('gd_documentos', 'DELETE', null, `?id=eq.${encodeURIComponent(id)}`);
  if (r === null) return;
  rutas.forEach(sgdBorrarArchivo);
  closeModal('modal-sgd'); showNotif('🗑 Documento eliminado');
  renderSGD('recargar');
}
window.sgdEliminarDoc = sgdEliminarDoc;

function sgdNuevaVersion(docId) {
  const d = SGD.docs.find(x => x.id === docId); if (!d || !sgdGestiona()) return;
  if (sgdEnCurso(docId)) { showNotif('Este documento ya tiene una versión en curso', 'error'); return; }
  const n = Math.max(0, ...sgdVersDoc(docId).map(v => v.numero)) + 1;
  sgdModal(`＋ Nueva versión (v${n}) · ${d.codigo}`,
    `<div class="text-xs text-muted mb-2">La versión vigente${d.version_publicada ? ' (v' + d.version_publicada + ')' : ''} sigue publicada hasta que esta nueva se revise, se apruebe y se publique; en ese momento quedará obsoleta.</div>`
    + sgdFormArchivo() + `
    <div class="flex gap-3 mt-2"><button class="btn btn-ghost" style="flex:1" onclick="sgdVerDoc('${sgdE(docId)}')">Volver</button>
      <button class="btn btn-primary" style="flex:1" id="gd-btn" onclick="sgdGuardarNuevaVersion('${sgdE(docId)}')">💾 Crear versión</button></div>`, 620);
}
async function sgdGuardarNuevaVersion(docId) {
  const file = sgdLeerArchivo(true); if (file === undefined) return;
  const cambio = document.getElementById('gd-cambio').value.trim();
  if (!cambio) { showNotif('Describe qué cambió en esta versión', 'error'); return; }
  sgdBoton('⏳ Subiendo…');
  const ok = await sgdCrearVersion(docId, file, cambio);
  if (!ok) { sgdBoton(); return; }
  showNotif('🗂 Nueva versión creada. Envíala a revisión cuando esté lista.');
  await renderSGD('recargar'); sgdVerDoc(docId);
}
window.sgdNuevaVersion = sgdNuevaVersion; window.sgdGuardarNuevaVersion = sgdGuardarNuevaVersion;

function sgdEditarVersion(verId) {
  const v = SGD.vers.find(x => x.id === verId); if (!v || v.estado !== 'creacion' || !sgdGestiona()) return;
  const d = SGD.docs.find(x => x.id === v.doc_id);
  sgdModal(`✏️ ${d?.codigo || ''} · v${v.numero}`, `
    ${v.devoluciones && v.ultimo_comentario ? `<div style="background:#fef3c7;padding:8px 10px;border-radius:8px;font-size:13px;margin-bottom:10px">↩️ Observaciones: ${sgdE(v.ultimo_comentario)}</div>` : ''}
    <div class="form-group"><label class="form-label">Archivo ${v.archivo_nombre ? `<span class="text-muted" style="font-weight:400">· actual: ${sgdE(v.archivo_nombre)} (súbelo solo si lo reemplazas)</span>` : '*'}</label>
      <input type="file" class="form-input" id="gd-file" accept="${SGD_ACEPTA}"></div>
    <div class="form-group"><label class="form-label">Descripción del cambio</label><input class="form-input" id="gd-cambio" value="${sgdE(v.descripcion_cambio || '')}"></div>
    <div class="flex gap-3 mt-2"><button class="btn btn-ghost" style="flex:1" onclick="sgdVerDoc('${sgdE(v.doc_id)}')">Volver</button>
      <button class="btn btn-primary" style="flex:1" id="gd-btn" onclick="sgdGuardarVersion('${sgdE(verId)}')">💾 Guardar</button></div>`, 620);
}
async function sgdGuardarVersion(verId) {
  const v = SGD.vers.find(x => x.id === verId); if (!v) return;
  const file = sgdLeerArchivo(!v.archivo_ruta); if (file === undefined) return;
  sgdBoton('⏳ Guardando…');
  const r = await sbFetch('gd_versiones', 'PATCH', { descripcion_cambio: document.getElementById('gd-cambio').value.trim() }, `?id=eq.${encodeURIComponent(verId)}`);
  if (r === null) { sgdBoton(); return; }
  if (file && !(await sgdSubirArchivo(v.doc_id, verId, file, v.archivo_ruta))) { sgdBoton(); return; }
  showNotif('✅ Versión actualizada');
  await renderSGD('recargar'); sgdVerDoc(v.doc_id);
}
window.sgdEditarVersion = sgdEditarVersion; window.sgdGuardarVersion = sgdGuardarVersion;

async function sgdDescartarVersion(verId) {
  const v = SGD.vers.find(x => x.id === verId); if (!v) return;
  if (!confirm(`¿Descartar el borrador v${v.numero}? Se borra su archivo.`)) return;
  const abierto = sgdModalAbierto();
  const r = await sbFetch('gd_versiones', 'DELETE', null, `?id=eq.${encodeURIComponent(verId)}`);
  if (r === null) return;
  if (v.archivo_ruta) sgdBorrarArchivo(v.archivo_ruta);
  showNotif('🗑 Borrador descartado');
  await renderSGD('recargar');
  if (abierto) sgdVerDoc(v.doc_id);
}
window.sgdDescartarVersion = sgdDescartarVersion;

// ─── Flujo ───────────────────────────────────────────────────
function sgdEnviarRevision(verId) {
  const v = SGD.vers.find(x => x.id === verId); if (!v) return;
  if (!v.archivo_ruta) { showNotif('Adjunta el archivo antes de enviarlo a revisión', 'error'); sgdEditarVersion(verId); return; }
  const d = SGD.docs.find(x => x.id === v.doc_id);
  const lideres = SGD.lideres || [];
  // Sugerir al revisor anterior o al líder del área dueña del documento
  const sugerido = v.revisor_user || lideres.find(l => (l.areas || []).includes(sgdArea(d?.area_id)))?.user_id || '';
  sgdModal(`📤 Enviar a revisión · ${d?.codigo || ''} v${v.numero}`, `
    <div class="form-group"><label class="form-label">¿Quién revisa? *</label>
      <select class="form-select" id="gd-revisor"><option value="">Elegir líder…</option>${lideres.map(l =>
        `<option value="${sgdE(l.user_id)}" ${l.user_id === sugerido ? 'selected' : ''}>${sgdE(l.nombre)}${l.areas?.length ? ' — ' + sgdE(l.areas.join(', ')) : ''}${l.correo ? '' : ' (sin correo)'}</option>`).join('')}</select>
      <div class="text-xs text-muted mt-1">Normalmente el líder del área dueña del documento. Recibe un aviso en la intranet y en su correo corporativo.</div></div>
    <div class="form-group"><label class="form-label">Mensaje para el revisor</label><textarea class="form-textarea" id="gd-com" rows="2"></textarea></div>
    <div class="flex gap-3 mt-2"><button class="btn btn-ghost" style="flex:1" onclick="closeModal('modal-sgd')">Cancelar</button>
      <button class="btn btn-primary" style="flex:1" id="gd-btn" onclick="sgdConfirmarEnvio('${sgdE(verId)}')">📤 Enviar</button></div>`, 600);
}
async function sgdConfirmarEnvio(verId) {
  const rev = document.getElementById('gd-revisor').value;
  if (!rev) { showNotif('Elige quién revisa el documento', 'error'); return; }
  await sgdTransicion(verId, 'enviar_revision', document.getElementById('gd-com').value.trim(), rev);
}
window.sgdEnviarRevision = sgdEnviarRevision; window.sgdConfirmarEnvio = sgdConfirmarEnvio;

const SGD_TXT = {
  aprobar_revision: { t: '✅ Confirmar revisión', b: 'Confirmar revisión', d: 'El documento pasa a Gerencia para su aprobación.', com: 'Observaciones (opcional)' },
  aprobar:          { t: '🏛 Aprobar documento', b: 'Aprobar', d: 'HSEQ podrá publicarlo.', com: 'Comentario (opcional)' },
  publicar:         { t: '📢 Publicar versión', b: 'Publicar', d: 'Queda vigente y la versión publicada anterior pasa a obsoleta. Se avisa a todos los líderes por correo.', com: 'Nota de publicación (opcional)' },
  devolver:         { t: '↩️ Devolver para ajustes', b: 'Devolver', d: 'Vuelve a "Creación" y HSEQ recibe tus observaciones.', com: 'Motivo de la devolución *' },
};
function sgdAccion(verId, accion) {
  const v = SGD.vers.find(x => x.id === verId), d = SGD.docs.find(x => x.id === v?.doc_id), t = SGD_TXT[accion];
  if (!v || !t) return;
  sgdModal(`${t.t} · ${d?.codigo || ''} v${v.numero}`, `
    <div style="font-weight:700;color:var(--navy)">${sgdE(d?.nombre || '')}</div>
    <div class="text-sm text-muted mb-3">${t.d}</div>
    ${v.archivo_ruta ? `<button class="btn btn-ghost btn-sm mb-3" onclick="sgdAbrir('${sgdE(v.archivo_ruta)}')">👁️ Ver el documento antes de decidir</button>` : ''}
    <div class="form-group"><label class="form-label">${t.com}</label><textarea class="form-textarea" id="gd-com" rows="3"></textarea></div>
    <div class="flex gap-3 mt-2"><button class="btn btn-ghost" style="flex:1" onclick="closeModal('modal-sgd')">Cancelar</button>
      <button class="btn ${accion === 'devolver' ? 'btn-ghost' : 'btn-primary'}" style="flex:1" id="gd-btn" onclick="sgdConfirmarAccion('${sgdE(verId)}','${accion}')">${t.b}</button></div>`, 600);
}
async function sgdConfirmarAccion(verId, accion) {
  const com = document.getElementById('gd-com').value.trim();
  if (accion === 'devolver' && !com) { showNotif('Escribe el motivo de la devolución', 'error'); return; }
  await sgdTransicion(verId, accion, com);
}
window.sgdAccion = sgdAccion; window.sgdConfirmarAccion = sgdConfirmarAccion;

async function sgdTransicion(verId, accion, comentario, revisor = null) {
  sgdBoton('⏳ Procesando…');
  const r = await sbFetch('rpc/gd_transicion', 'POST', { p_version: verId, p_accion: accion, p_comentario: comentario || '', p_revisor: revisor });
  if (r === null) { sgdBoton(); return; }
  showNotif({ enviar_revision: '📤 Enviado a revisión', aprobar_revision: '✅ Revisión confirmada: pasa a Gerencia',
              aprobar: '🏛 Documento aprobado', publicar: '📢 Versión publicada; la anterior quedó obsoleta',
              devolver: '↩️ Documento devuelto a HSEQ' }[accion]);
  closeModal('modal-sgd');
  sgdVaciarCola();          // despacha de inmediato el correo de este paso
  sgdActualizarBadge();
  await renderSGD('recargar');
}

// ─── Lectores ────────────────────────────────────────────────
async function sgdCambiarLectura(id, campo, valor) {
  const r = await sbFetch('gd_documentos', 'PATCH', { [campo]: !!valor }, `?id=eq.${encodeURIComponent(id)}`);
  if (r === null) { sgdVerDoc(id); return; }
  const d = SGD.docs.find(x => x.id === id); if (d) d[campo] = !!valor;
  showNotif('✅ Permiso de lectura actualizado');
  renderSGD();
}
async function sgdAgregarLector(id) {
  const uid = document.getElementById('sgd-lector')?.value;
  if (!uid) { showNotif('Elige un líder', 'error'); return; }
  const r = await sbFetch('gd_lectores', 'POST', { doc_id: id, user_id: uid, autorizado_por: SC.user?.name || '' }, '', { Prefer: 'return=minimal' });
  if (r === null) return;
  SGD.lectores.push({ doc_id: id, user_id: uid });
  const d = SGD.docs.find(x => x.id === id);
  if (typeof crearNotificacion === 'function' && d?.version_publicada_id) {
    crearNotificacion({ userId: uid }, { titulo: '🔑 Nuevo documento disponible', mensaje: `${d.codigo} · ${d.nombre}`, tipo: 'info', refTabla: 'gd_documentos', refId: id, vista: 'sgd' });
  }
  showNotif('🔑 Líder autorizado para leer el documento');
  renderSGD(); sgdVerDoc(id);
}
async function sgdQuitarLector(id, uid) {
  const r = await sbFetch('gd_lectores', 'DELETE', null, `?doc_id=eq.${encodeURIComponent(id)}&user_id=eq.${encodeURIComponent(uid)}`);
  if (r === null) return;
  SGD.lectores = SGD.lectores.filter(l => !(l.doc_id === id && l.user_id === uid));
  showNotif('Acceso retirado');
  renderSGD(); sgdVerDoc(id);
}
window.sgdCambiarLectura = sgdCambiarLectura; window.sgdAgregarLector = sgdAgregarLector; window.sgdQuitarLector = sgdQuitarLector;
