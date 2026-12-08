// ═══════════════════════════════════════════════════════════════
// SPECIAL RRHH · COMITÉ DE LÍDERES (vista 'delegaciones')
//   · Compromisos del comité con fecha y uno o varios responsables.
//     Estados: pendiente, cumplido, retrasado, reagendado (nueva
//     fecha) e incumplido, con historial de cada cambio.
//   · Agenda del próximo comité con todos los líderes de área.
//   · Google Calendar: cada compromiso y cada comité se crean como
//     evento con los responsables / líderes invitados (Google Meet en
//     el comité). Sin Client ID configurado se abre Google Calendar con
//     el evento ya diligenciado para guardarlo y enviar invitaciones.
//   · Tareas delegadas por Gerencia (gerencia.js) quedan como pestaña.
// Tablas, RLS y avisos: supabase_comite_lideres.sql
// ═══════════════════════════════════════════════════════════════

// ─── Configuración de Google Calendar ───────────────────────
// Client ID OAuth (tipo "Aplicación web") de Google Cloud con la Calendar API
// habilitada y el dominio de la plataforma en "Orígenes de JavaScript autorizados".
// Vacío = se usa el enlace de Google Calendar prellenado (sin configuración).
// Las invitaciones van al correo corporativo de cada líder (supabase_lideres_area.sql).
const COMITE_GOOGLE_CLIENT_ID = window.SC_GOOGLE_CLIENT_ID || '';
const COMITE_ZONA = 'America/Bogota';

const CM = { comites: [], comps: [], lideres: [], ok: null, tab: 'compromisos', vista: 'kanban', soloMios: false, fComite: '', fResp: '' };
const CM_EST = {
  pendiente:  { t: 'Pendiente',  c: 'blue',   icon: '🕓' },
  retrasado:  { t: 'Retrasado',  c: 'orange', icon: '⏰' },
  reagendado: { t: 'Reagendado', c: 'purple', icon: '📅' },
  cumplido:   { t: 'Cumplido',   c: 'green',  icon: '✅' },
  incumplido: { t: 'Incumplido', c: 'red',    icon: '❌' },
};
const CM_PRIO = { alta: ['Alta', 'red'], media: ['Media', 'amber'], baja: ['Baja', 'blue'] };
const cmHoy = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };   // fecha local
const cmHabil = f => { const d = new Date(f + 'T12:00:00').getDay(); return d === 6 ? cmSumarDias(f, 2) : d === 0 ? cmSumarDias(f, 1) : f; };   // sábado/domingo → lunes
const cmEsAdmin = () => ['superadmin', 'gerencia', 'lider_rrhh', 'analista_rrhh'].includes(SC.user?.role);
const cmAbierto = c => ['pendiente', 'retrasado', 'reagendado'].includes(c.estado);
const cmVencido = c => cmAbierto(c) && c.fecha_compromiso < cmHoy();
const cmEsMio = c => (c.responsables || []).some(r => r.user_id === SC.user?.id);
const cmFecha = f => f ? new Date(f + 'T12:00:00').toLocaleDateString('es-CO', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' }) : '—';
const cmAreaNombre = id => (SC.areas || []).find(a => String(a.id) === String(id))?.name || '';
// Un líder puede tener varias áreas: "Taller, Bodega"
const cmAreasLider = l => (l.areas && l.areas.length ? l.areas : [l.area_id]).map(cmAreaNombre).filter(Boolean).join(', ');
const cmId = p => p + Date.now() + Math.random().toString(36).slice(2, 6);
const cmJson = (v, d) => { try { return typeof v === 'string' ? JSON.parse(v) : (v ?? d); } catch (e) { return d; } };
const cmSumarDias = (f, n) => { const d = new Date(f + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const cmModal = (t, h, w) => (typeof gdModal === 'function' ? gdModal(t, h, w) : pesvModal(t, h, w));
const cmCerrar = () => (typeof gdCerrar === 'function' ? gdCerrar() : closeModal('modal-pesv'));
window.cmCerrar = cmCerrar;

// ─── Carga ──────────────────────────────────────────────────
async function cmCargar() {
  const [comites, comps, lideres] = await Promise.all([
    sbFetch('comites', 'GET', null, '?select=*&order=fecha.desc&limit=200'),
    sbFetch('comite_compromisos', 'GET', null, '?select=*&order=fecha_compromiso.asc&limit=2000'),
    sbFetch('rpc/comite_lideres', 'POST', {}),
  ]);
  CM.ok = comites !== null && comps !== null;
  CM.comites = (comites || []).map(c => ({ ...c, invitados: cmJson(c.invitados, []), asistentes: cmJson(c.asistentes, []) }));
  CM.comps = (comps || []).map(c => ({ ...c, responsables: cmJson(c.responsables, []), historial: cmJson(c.historial, []) }));
  CM.lideres = Array.isArray(lideres) ? lideres : [];
}
const cmProximo = () => CM.comites.filter(c => c.estado === 'programado' && c.fecha >= cmHoy()).sort((a, b) => (a.fecha + (a.hora || '')).localeCompare(b.fecha + (b.hora || '')))[0] || null;
const cmComite = id => CM.comites.find(c => c.id === id);

// ═══════════════════════════════════════════════════════════════
// GOOGLE CALENDAR
// ═══════════════════════════════════════════════════════════════
const GCAL = { token: null, exp: 0, cargando: null };
const gcalConfigurado = () => !!COMITE_GOOGLE_CLIENT_ID;
function gcalPrecargar() {
  if (!gcalConfigurado()) return null;
  if (GCAL.cargando) return GCAL.cargando;
  GCAL.cargando = new Promise((res, rej) => {
    if (window.google?.accounts?.oauth2) return res();
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
    s.onload = () => res(); s.onerror = () => { GCAL.cargando = null; rej(new Error('No se pudo cargar Google')); };
    document.head.appendChild(s);
  });
  return GCAL.cargando;
}
// Debe llamarse directamente desde el clic (la autorización de Google abre una ventana emergente)
function gcalToken() {
  if (GCAL.token && Date.now() < GCAL.exp) return Promise.resolve(GCAL.token);
  if (!window.google?.accounts?.oauth2) return Promise.reject(new Error('Google aún no está listo; intenta de nuevo en un momento'));
  return new Promise((res, rej) => {
    const cliente = google.accounts.oauth2.initTokenClient({
      client_id: COMITE_GOOGLE_CLIENT_ID,
      scope: 'https://www.googleapis.com/auth/calendar.events',
      callback: r => { if (r.error) return rej(new Error(r.error_description || r.error)); GCAL.token = r.access_token; GCAL.exp = Date.now() + ((r.expires_in || 3600) - 60) * 1000; res(GCAL.token); },
      error_callback: e => rej(new Error(e?.type === 'popup_closed' ? 'Se cerró la ventana de Google' : 'Google no autorizó el acceso al calendario')),
    });
    cliente.requestAccessToken({ prompt: '' });
  });
}
async function gcalApi(metodo, ruta, cuerpo, params = {}) {
  const token = await gcalToken();
  const q = new URLSearchParams(params).toString();
  const r = await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events${ruta}${q ? '?' + q : ''}`, {
    method: metodo, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  if (!r.ok) { const t = await r.text(); throw new Error(`Google Calendar ${r.status}: ${t.slice(0, 160)}`); }
  return r.status === 204 ? {} : r.json();
}
// Evento de día completo (compromiso) o con hora (comité)
function gcalEvento({ titulo, detalles, lugar, invitados, fecha, hora, duracion, meet }) {
  const ev = { summary: titulo, description: detalles, location: lugar || undefined,
    attendees: (invitados || []).filter(Boolean).map(email => ({ email })), guestsCanSeeOtherGuests: true,
    reminders: { useDefault: false, overrides: hora ? [{ method: 'popup', minutes: 30 }, { method: 'email', minutes: 1440 }] : [{ method: 'popup', minutes: 1440 }, { method: 'email', minutes: 1440 }] } };
  if (hora) {
    const hh = hora.slice(0, 5), fin = new Date(new Date(`${fecha}T${hh}:00Z`).getTime() + (duracion || 60) * 60000).toISOString().slice(0, 19);
    ev.start = { dateTime: `${fecha}T${hh}:00`, timeZone: COMITE_ZONA }; ev.end = { dateTime: fin, timeZone: COMITE_ZONA };
  } else { ev.start = { date: fecha }; ev.end = { date: cmSumarDias(fecha, 1) }; }
  if (meet) ev.conferenceData = { createRequest: { requestId: cmId('meet'), conferenceSolutionKey: { type: 'hangoutsMeet' } } };
  return ev;
}
// Enlace de Google Calendar con el evento prellenado (no requiere configuración)
function gcalPlantilla({ titulo, detalles, lugar, invitados, fecha, hora, duracion }) {
  const f = fecha.replace(/-/g, '');
  let dates;
  if (hora) {
    const [h, m] = hora.slice(0, 5).split(':').map(Number), fin = h * 60 + m + (duracion || 60);
    const d2 = fin >= 1440 ? cmSumarDias(fecha, 1).replace(/-/g, '') : f, mm = fin % 1440;
    dates = `${f}T${hora.slice(0, 5).replace(':', '')}00/${d2}T${String(Math.floor(mm / 60)).padStart(2, '0')}${String(mm % 60).padStart(2, '0')}00`;
  } else dates = `${f}/${cmSumarDias(fecha, 1).replace(/-/g, '')}`;
  const p = new URLSearchParams({ action: 'TEMPLATE', text: titulo, dates, details: detalles || '', ctz: COMITE_ZONA });
  if (lugar) p.set('location', lugar);
  if (invitados?.length) p.set('add', invitados.filter(Boolean).join(','));
  return 'https://calendar.google.com/calendar/render?' + p.toString();
}
const cmUrlApp = () => location.origin + location.pathname;
function cmDatosEventoComp(c) {
  const com = cmComite(c.comite_id);
  return { titulo: `🤝 Compromiso Comité de Líderes: ${c.titulo}`, fecha: c.fecha_compromiso,
    invitados: (c.responsables || []).map(r => r.email),
    detalles: [c.descripcion || '', '', `Responsables: ${(c.responsables || []).map(r => r.nombre).join(', ')}`,
      `Fecha de entrega: ${cmFecha(c.fecha_compromiso)}`, com ? `Comité del ${cmFecha(com.fecha)}` : '', '',
      `Seguimiento en la plataforma: ${cmUrlApp()} → Comité de Líderes`].join('\n') };
}
function cmDatosEventoComite(m) {
  const abiertos = CM.comps.filter(cmAbierto);
  return { titulo: '🤝 Comité de Líderes · Special Car', fecha: m.fecha, hora: m.hora, duracion: m.duracion_min, lugar: m.lugar,
    invitados: (m.invitados || []).map(i => i.email), meet: true,
    detalles: [m.agenda || '', '', `Compromisos abiertos para revisar: ${abiertos.length}`,
      ...abiertos.slice(0, 25).map(c => `• ${c.titulo} — ${(c.responsables || []).map(r => r.nombre).join(', ')} — ${c.fecha_compromiso}`),
      '', `Plataforma: ${cmUrlApp()} → Comité de Líderes`].join('\n') };
}

// ═══════════════════════════════════════════════════════════════
// VISTA PRINCIPAL
// ═══════════════════════════════════════════════════════════════
async function renderComite(tab, sinRecargar) {
  const root = document.getElementById('delegaciones-root'); if (!root) return;
  if (typeof gdPuedeVerTareas === 'function' && !gdPuedeVerTareas()) { root.innerHTML = VZ.empty('No tienes acceso al Comité de Líderes.'); return; }
  if (tab) CM.tab = tab;
  const pre = gcalPrecargar(); if (pre) pre.catch(() => {});
  if (!sinRecargar || CM.ok === null) { root.innerHTML = '<div class="vz-empty">Cargando Comité de Líderes…</div>'; await cmCargar(); }
  const tabs = [['compromisos', '📌 Compromisos'], ['comites', '🗓 Reuniones del comité'], ['delegadas', '📤 Tareas delegadas']];
  const prox = cmProximo();
  root.innerHTML = `<div id="cm-root">
    <div class="vz-head">
      <h2>Comité de Líderes<small>Compromisos con fecha y responsables · reuniones del comité · Google Calendar</small></h2>
      <div class="vz-head-actions">
        ${CM.ok ? `<button class="btn btn-ghost btn-sm" onclick="cmInforme()">📑 Informe</button><button class="btn btn-ghost btn-sm" onclick="cmCSV()">⬇️ CSV</button>` : ''}
        ${CM.ok && cmEsAdmin() ? `<button class="btn btn-ghost btn-sm" onclick="cmFormComite()">📅 Agendar comité</button><button class="btn btn-primary btn-sm" onclick="cmFormCompromiso()">+ Compromiso</button>` : ''}
      </div>
    </div>
    ${CM.ok === false ? `<div class="info-box mb-3" style="border-left:3px solid var(--amber);font-size:12px">⚙️ Para activar el Comité de Líderes ejecuta <code>supabase_comite_lideres.sql</code> en Supabase → SQL Editor.</div>` : ''}
    ${prox ? `<div class="glass-card p-3 mb-3" style="display:flex;gap:14px;align-items:center;flex-wrap:wrap;border-left:4px solid #2563eb">
      <div style="font-size:26px">🤝</div>
      <div style="flex:1;min-width:220px"><div style="font-weight:700;color:var(--navy)">Próximo comité: ${cmFecha(prox.fecha)}${prox.hora ? ' · ' + prox.hora.slice(0, 5) : ''}</div>
        <div class="text-xs text-muted">${VZ.esc(prox.lugar || 'Sin lugar definido')} · ${prox.invitados.length} invitado(s) · ${CM.comps.filter(cmAbierto).length} compromiso(s) abiertos por revisar</div></div>
      ${prox.enlace ? `<a class="btn btn-ghost btn-sm" href="${VZ.esc(prox.enlace)}" target="_blank" rel="noopener">🎥 Unirse</a>` : ''}
      <button class="btn btn-ghost btn-sm" onclick="cmVerComite('${prox.id}')">Ver reunión</button>
      ${cmEsAdmin() ? `<button class="btn btn-primary btn-sm" onclick="cmRevision('${prox.id}')">📋 Revisar compromisos</button>` : ''}
    </div>` : (CM.ok && cmEsAdmin() ? `<div class="glass-card p-3 mb-3" style="border-left:4px solid var(--amber);font-size:13px">No hay un próximo comité agendado. <a href="#" onclick="cmFormComite();return false">📅 Agendar ahora</a></div>` : '')}
    <div class="tabs mb-3" style="flex-wrap:wrap">${tabs.map(([k, t]) => `<div class="tab ${CM.tab === k ? 'active' : ''}" onclick="renderComite('${k}', true)">${t}</div>`).join('')}</div>
    <div id="cm-body"></div></div>`;
  const body = document.getElementById('cm-body');
  if (CM.tab === 'delegadas') { body.innerHTML = '<div id="cm-delegadas"></div>'; if (typeof renderDelegaciones === 'function') renderDelegaciones(); return; }
  if (!CM.ok) { body.innerHTML = VZ.empty('El Comité de Líderes aún no está activado.'); return; }
  if (CM.tab === 'comites') cmPintarComites(body); else cmPintarCompromisos(body);
}
window.renderComite = renderComite;

// ─── Pestaña compromisos ────────────────────────────────────
function cmFiltrados() {
  return CM.comps.filter(c => (!CM.soloMios || cmEsMio(c)) && (!CM.fComite || c.comite_id === CM.fComite)
    && (!CM.fResp || (c.responsables || []).some(r => r.user_id === CM.fResp)));
}
function cmPintarCompromisos(el) {
  const L = cmFiltrados(), abiertos = L.filter(cmAbierto), venc = L.filter(cmVencido);
  const cerr = L.filter(c => ['cumplido', 'incumplido'].includes(c.estado)), cumpl = L.filter(c => c.estado === 'cumplido').length;
  const pct = cerr.length ? cumpl / cerr.length * 100 : null;
  const kpis = [
    VZ.kpi({ label: 'Compromisos abiertos', value: VZ.num(abiertos.length), icon: '📌', tone: 'navy', sub: `${L.length} en total` }),
    VZ.kpi({ label: 'Vencidos', value: VZ.num(venc.length), icon: '⏰', tone: venc.length ? 'red' : 'green', sub: 'abiertos con fecha pasada' }),
    VZ.kpi({ label: 'Cumplimiento', value: pct == null ? '—' : VZ.num(pct, 0), unit: pct == null ? '' : '%', icon: '🎯', tone: pct == null ? 'slate' : pct >= 80 ? 'green' : pct >= 60 ? 'amber' : 'red', sub: `${cumpl} cumplidos de ${cerr.length} cerrados` }),
    VZ.kpi({ label: 'Reagendados', value: VZ.num(L.filter(c => c.estado === 'reagendado').length), icon: '📅', tone: 'purple' }),
    VZ.kpi({ label: 'Incumplidos', value: VZ.num(L.filter(c => c.estado === 'incumplido').length), icon: '❌', tone: 'red' }),
  ].join('');
  // Cumplimiento y carga por líder
  const porLider = {};
  L.forEach(c => (c.responsables || []).forEach(r => { const k = r.nombre || r.email; porLider[k] = porLider[k] || { ab: 0, cu: 0, in: 0 };
    if (c.estado === 'cumplido') porLider[k].cu++; else if (c.estado === 'incumplido') porLider[k].in++; else porLider[k].ab++; }));
  const colorPct = p => p >= 80 ? '#16a34a' : p >= 60 ? '#f59e0b' : '#dc2626';
  const barras = VZ.bars(Object.entries(porLider).filter(([, v]) => v.cu + v.in).map(([k, v]) => { const p = Math.round(v.cu / (v.cu + v.in) * 100); return { label: k, value: p, color: colorPct(p) }; }), { max: 100, unit: '%', limit: 12 });
  const cargas = VZ.bars(Object.entries(porLider).filter(([, v]) => v.ab).map(([k, v]) => ({ label: k, value: v.ab, color: '#2563eb' })), { limit: 12 });
  const resp = [...new Map(CM.comps.flatMap(c => c.responsables || []).map(r => [r.user_id, r])).values()].sort((a, b) => String(a.nombre).localeCompare(String(b.nombre)));
  const filtros = `<div class="filter-bar mb-3" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
    <select class="form-select" style="width:220px" onchange="CM.fComite=this.value;renderComite(null,true)"><option value="">Todos los comités</option>${CM.comites.map(m => `<option value="${m.id}" ${CM.fComite === m.id ? 'selected' : ''}>Comité ${cmFecha(m.fecha)}</option>`).join('')}</select>
    <select class="form-select" style="width:220px" onchange="CM.fResp=this.value;renderComite(null,true)"><option value="">Todos los responsables</option>${resp.map(r => `<option value="${r.user_id}" ${CM.fResp === r.user_id ? 'selected' : ''}>${VZ.esc(r.nombre)}</option>`).join('')}</select>
    <label class="text-sm" style="display:flex;gap:6px;align-items:center;cursor:pointer"><input type="checkbox" ${CM.soloMios ? 'checked' : ''} onchange="CM.soloMios=this.checked;renderComite(null,true)"> Solo mis compromisos</label>
    <div style="margin-left:auto">${VZ.toggle(CM.vista, [{ k: 'kanban', t: '▦ Kanban' }, { k: 'tabla', t: '☰ Tabla' }], 'cmVista')}</div></div>`;
  el.innerHTML = `<div class="vz-kpis">${kpis}</div>${filtros}
    ${L.length ? (CM.vista === 'tabla' ? cmTabla(L) : cmKanban(L)) : VZ.empty(cmEsAdmin() ? 'Aún no hay compromisos. Usa “+ Compromiso” para crear el primero.' : 'No hay compromisos para mostrar.')}
    <div class="vz-grid" style="margin-top:14px">
      ${VZ.panel('Cumplimiento por líder', barras, { sub: 'Cumplidos ÷ (cumplidos + incumplidos)', span: 6 })}
      ${VZ.panel('Compromisos abiertos por líder', cargas, { sub: 'Carga actual de cada responsable', span: 6 })}
    </div>`;
}
function cmVista(v) { CM.vista = v; renderComite(null, true); }
window.cmVista = cmVista;

function cmAcciones(c) {
  let a = '';
  if (cmEsAdmin()) {
    if (c.estado !== 'cumplido') a += `<button class="btn btn-ghost btn-sm" title="Cumplido" onclick="cmCambiarEstado('${c.id}','cumplido')">✅</button>`;
    if (cmAbierto(c) && c.estado !== 'retrasado') a += `<button class="btn btn-ghost btn-sm" title="Retrasado" onclick="cmCambiarEstado('${c.id}','retrasado')">⏰</button>`;
    a += `<button class="btn btn-ghost btn-sm" title="Reagendar (nueva fecha)" onclick="cmCambiarEstado('${c.id}','reagendado')">📅</button>`;
    if (c.estado !== 'incumplido') a += `<button class="btn btn-ghost btn-sm" title="Incumplido" onclick="cmCambiarEstado('${c.id}','incumplido')">❌</button>`;
    a += `<button class="btn btn-ghost btn-sm" title="Eliminar compromiso" onclick="cmEliminar('${c.id}')">🗑</button>`;
  } else if (cmEsMio(c) && cmAbierto(c)) a = `<button class="btn btn-ghost btn-sm" onclick="cmAvance('${c.id}')">📝 Reportar avance</button>`;
  return a;
}
function cmKanban(L) {
  const card = c => {
    const [pt, pc] = CM_PRIO[c.prioridad] || CM_PRIO.media, com = cmComite(c.comite_id);
    const chips = [{ t: (cmVencido(c) ? '⏰ Vencido ' : '📅 ') + c.fecha_compromiso, c: cmVencido(c) ? 'red' : '' }, { t: pt, c: pc }];
    if (c.fecha_original && c.fecha_original !== c.fecha_compromiso) chips.push({ t: `Original ${c.fecha_original}`, c: 'purple' });
    if (cmEsMio(c)) chips.push({ t: 'Mío', c: 'teal' });
    return { id: c.id, title: c.titulo, sub: `${(c.responsables || []).map(r => r.nombre).join(', ')}${com ? ' · Comité ' + com.fecha : ''}${c.avance ? ' · Avance: ' + c.avance : ''}`,
      chips, actions: cmAcciones(c), onclick: `cmVer('${c.id}')` };
  };
  return VZ.kanban(Object.entries(CM_EST).map(([k, e]) => ({ key: k, title: `${e.icon} ${e.t}`, color: e.c,
    cards: L.filter(c => c.estado === k).sort((a, b) => a.fecha_compromiso.localeCompare(b.fecha_compromiso)).map(card) })),
    cmEsAdmin() ? { limit: 40, onDrop: 'cmSoltar' } : { limit: 40 });
}
function cmSoltar(id, estado) { const c = CM.comps.find(x => x.id === id); if (c && c.estado !== estado && CM_EST[estado]) cmCambiarEstado(id, estado); }
window.cmSoltar = cmSoltar;
function cmTabla(L) {
  return `<div class="glass-card p-3"><div class="table-wrap"><table class="data-table" style="font-size:12px">
    <thead><tr><th>Compromiso</th><th>Responsables</th><th>Comité</th><th>Fecha</th><th>Estado</th><th>Avance</th><th></th></tr></thead>
    <tbody>${L.slice().sort((a, b) => a.fecha_compromiso.localeCompare(b.fecha_compromiso)).map(c => { const e = CM_EST[c.estado] || {};
      return `<tr style="cursor:pointer" onclick="cmVer('${c.id}')"><td><b>${VZ.esc(c.titulo)}</b></td><td>${VZ.esc((c.responsables || []).map(r => r.nombre).join(', '))}</td>
        <td>${VZ.esc(cmComite(c.comite_id)?.fecha || '—')}</td><td style="${cmVencido(c) ? 'color:#dc2626;font-weight:700' : ''}">${c.fecha_compromiso}${c.fecha_original && c.fecha_original !== c.fecha_compromiso ? `<div class="text-xs text-muted">orig. ${c.fecha_original}</div>` : ''}</td>
        <td><span class="vz-chip c-${e.c}">${e.icon} ${e.t}</span></td><td class="text-xs">${VZ.esc(c.avance || '')}</td>
        <td onclick="event.stopPropagation()" style="white-space:nowrap">${cmAcciones(c)}</td></tr>`; }).join('')}</tbody></table></div></div>`;
}

// ─── Pestaña reuniones ──────────────────────────────────────
function cmPintarComites(el) {
  if (!CM.comites.length) { el.innerHTML = VZ.empty(cmEsAdmin() ? 'Aún no hay comités. Usa “📅 Agendar comité”.' : 'Aún no hay comités agendados.'); return; }
  const filas = CM.comites.map(m => {
    const cs = CM.comps.filter(c => c.comite_id === m.id), cerr = cs.filter(c => ['cumplido', 'incumplido'].includes(c.estado));
    const pct = cerr.length ? Math.round(cs.filter(c => c.estado === 'cumplido').length / cerr.length * 100) : null;
    const est = { programado: ['Programado', 'blue'], realizado: ['Realizado', 'green'], cancelado: ['Cancelado', 'slate'] }[m.estado] || [m.estado, ''];
    return `<tr style="cursor:pointer" onclick="cmVerComite('${m.id}')"><td><b>${cmFecha(m.fecha)}</b>${m.hora ? ' · ' + m.hora.slice(0, 5) : ''}</td>
      <td><span class="vz-chip c-${est[1]}">${est[0]}</span></td><td>${VZ.esc(m.lugar || '—')}</td><td style="text-align:center">${m.invitados.length}</td>
      <td style="text-align:center">${cs.length}</td><td style="text-align:center">${cs.filter(cmAbierto).length}</td>
      <td style="text-align:center">${pct == null ? '—' : `<b style="color:${pct >= 80 ? '#16a34a' : pct >= 60 ? '#b45309' : '#dc2626'}">${pct}%</b>`}</td>
      <td onclick="event.stopPropagation()" style="white-space:nowrap">${m.enlace ? `<a class="btn btn-ghost btn-sm" href="${VZ.esc(m.enlace)}" target="_blank" rel="noopener">🎥</a>` : ''}<button class="btn btn-ghost btn-sm" onclick="cmActa('${m.id}')">📄 Acta</button></td></tr>`;
  }).join('');
  el.innerHTML = `<div class="glass-card p-3"><div class="table-wrap"><table class="data-table" style="font-size:12px">
    <thead><tr><th>Fecha</th><th>Estado</th><th>Lugar</th><th style="text-align:center">Invitados</th><th style="text-align:center">Compromisos</th><th style="text-align:center">Abiertos</th><th style="text-align:center">Cumplimiento</th><th></th></tr></thead>
    <tbody>${filas}</tbody></table></div></div>`;
}

// ═══════════════════════════════════════════════════════════════
// CREAR COMPROMISO
// ═══════════════════════════════════════════════════════════════
function cmChecklistLideres(prefijo, marcados = []) {
  if (!CM.lideres.length) return '<div class="text-xs text-muted">No se pudo cargar la lista de líderes (revisa que se haya ejecutado supabase_comite_lideres.sql).</div>';
  return `<input class="form-input mb-2" placeholder="🔍 Buscar líder…" oninput="cmFiltrarChecks('${prefijo}', this.value)">
    <div style="max-height:210px;overflow:auto;border:1px solid #e5e9f2;border-radius:8px;padding:6px">
    ${CM.lideres.map(l => `<label class="${prefijo}-item" data-txt="${VZ.esc((l.nombre + ' ' + l.email + ' ' + cmAreasLider(l)).toLowerCase())}" style="display:flex;gap:8px;align-items:center;padding:5px 6px;border-radius:6px;cursor:pointer;font-size:12px">
      <input type="checkbox" class="${prefijo}-chk" value="${l.user_id}" ${marcados.includes(l.user_id) ? 'checked' : ''}>
      <span style="flex:1"><b>${VZ.esc(l.nombre)}</b> <span class="text-muted">· ${VZ.esc(l.rol === 'gerencia' ? 'Gerencia' : l.rol === 'lider_rrhh' ? 'Recursos Humanos' : cmAreasLider(l) || 'Líder de área')}</span></span>
      <span class="text-xs ${l.correo_corporativo === false ? '' : 'text-muted'}" ${l.correo_corporativo === false ? 'style="color:#b45309" title="Sin correo corporativo registrado: se invitará a este correo"' : ''}>${l.correo_corporativo === false ? '⚠️ ' : ''}${VZ.esc(l.email)}</span></label>`).join('')}</div>
    ${CM.lideres.some(l => l.correo_corporativo === false) ? `<div class="text-xs" style="color:#b45309;margin-top:4px">⚠️ ${CM.lideres.filter(l => l.correo_corporativo === false).length} líder(es) aún no registran su correo corporativo; la plataforma se los pide al iniciar sesión.</div>` : ''}
    <div class="flex gap-2 mt-1"><a href="#" class="text-xs" onclick="document.querySelectorAll('.${prefijo}-chk').forEach(c=>c.checked=true);return false">Marcar todos</a> · <a href="#" class="text-xs" onclick="document.querySelectorAll('.${prefijo}-chk').forEach(c=>c.checked=false);return false">Ninguno</a></div>`;
}
function cmFiltrarChecks(p, q) { q = q.toLowerCase(); document.querySelectorAll('.' + p + '-item').forEach(el => { el.style.display = el.dataset.txt.includes(q) ? '' : 'none'; }); }
window.cmFiltrarChecks = cmFiltrarChecks;
const cmMarcados = p => [...document.querySelectorAll('.' + p + '-chk:checked')].map(c => CM.lideres.find(l => l.user_id === c.value)).filter(Boolean)
  .map(l => ({ user_id: l.user_id, nombre: l.nombre, email: l.email, area_id: l.area_id }));
const cmTextoGcal = () => gcalConfigurado() ? 'Crear el evento en Google Calendar e invitar a los responsables (Google envía las invitaciones por correo)'
  : 'Abrir Google Calendar con el evento listo para guardar e invitar a los responsables';

function cmFormCompromiso() {
  if (!cmEsAdmin()) return;
  const prox = cmProximo(), ult = CM.comites.filter(m => m.fecha <= cmHoy() && m.estado !== 'cancelado')[0];
  const comDef = (ult || prox || {}).id || '';
  cmModal('🤝 Nuevo compromiso del comité', `
    <div class="form-group"><label class="form-label">Compromiso *</label><input class="form-input" id="cc-tit" placeholder="¿Qué se compromete a entregar?"></div>
    <div class="form-group"><label class="form-label">Detalle</label><textarea class="form-textarea" id="cc-desc" rows="2" placeholder="Alcance, entregable esperado, criterio de cumplimiento"></textarea></div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Fecha de entrega *</label><input type="date" class="form-input" id="cc-fecha" value="${cmHabil(cmSumarDias(cmHoy(), 15))}"></div>
      <div class="form-group"><label class="form-label">Prioridad</label><select class="form-select" id="cc-prio">${Object.entries(CM_PRIO).map(([k, [t]]) => `<option value="${k}" ${k === 'media' ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      <div class="form-group"><label class="form-label">Comité</label><select class="form-select" id="cc-com"><option value="">Sin comité</option>${CM.comites.filter(m => m.estado !== 'cancelado').map(m => `<option value="${m.id}" ${m.id === comDef ? 'selected' : ''}>${cmFecha(m.fecha)}</option>`).join('')}</select></div>
    </div>
    <div class="form-group"><label class="form-label">Responsables * <span class="text-xs text-muted">(uno o varios)</span></label>${cmChecklistLideres('ccr')}</div>
    <label class="text-sm" style="display:flex;gap:8px;align-items:flex-start;margin:6px 0 12px;cursor:pointer"><input type="checkbox" id="cc-gcal" checked> <span>📅 ${cmTextoGcal()}</span></label>
    <div class="flex gap-3"><button class="btn btn-ghost" style="flex:1" onclick="cmCerrar()">Cancelar</button>
      <button class="btn btn-primary" style="flex:1" id="cc-btn" onclick="cmGuardarCompromiso()">🤝 Crear compromiso</button></div>`, 680);
}
window.cmFormCompromiso = cmFormCompromiso;

async function cmGuardarCompromiso() {
  const titulo = document.getElementById('cc-tit').value.trim(), fecha = document.getElementById('cc-fecha').value;
  const responsables = cmMarcados('ccr'), conGcal = document.getElementById('cc-gcal').checked;
  if (!titulo || !fecha) { showNotif('Escribe el compromiso y su fecha', 'error'); return; }
  if (!responsables.length) { showNotif('Elige al menos un responsable', 'error'); return; }
  // La autorización de Google se pide primero, mientras el clic sigue activo
  const tokenP = conGcal && gcalConfigurado() ? gcalToken().catch(e => e) : null;
  const btn = document.getElementById('cc-btn'); if (btn) btn.disabled = true;
  const fila = { id: cmId('cc'), comite_id: document.getElementById('cc-com').value || null, titulo, descripcion: document.getElementById('cc-desc').value.trim(),
    responsables, fecha_compromiso: fecha, fecha_original: fecha, prioridad: document.getElementById('cc-prio').value, estado: 'pendiente',
    historial: [{ fecha: new Date().toISOString(), a: 'pendiente', por: SC.user?.name || '', nota: 'Compromiso creado' }],
    creado_por: SC.user?.name || '', creado_por_id: SC.user?.id || null, actualizado_por: SC.user?.name || '' };
  const r = await sbFetch('comite_compromisos', 'POST', fila);
  if (r === null) { if (btn) btn.disabled = false; return; }
  const c = { ...fila, ...(Array.isArray(r) && r[0] ? { ...r[0], responsables: cmJson(r[0].responsables, fila.responsables), historial: cmJson(r[0].historial, fila.historial) } : {}) };
  CM.comps.push(c);
  if (typeof registrarAuditoria === 'function') registrarAuditoria('crear', 'compromiso_comite', c.id, titulo);
  await cmTrasGuardar('compromiso', c, conGcal, tokenP);
}
window.cmGuardarCompromiso = cmGuardarCompromiso;

// Tras guardar: crea el evento en Google (si hay Client ID) o muestra el enlace prellenado
async function cmTrasGuardar(tipo, obj, conGcal, tokenP) {
  const datos = tipo === 'compromiso' ? cmDatosEventoComp(obj) : cmDatosEventoComite(obj);
  const tabla = tipo === 'compromiso' ? 'comite_compromisos' : 'comites';
  const ok = tipo === 'compromiso' ? '🤝 Compromiso creado · los responsables fueron notificados' : '📅 Comité agendado · los líderes fueron notificados';
  if (conGcal && gcalConfigurado()) {
    try {
      const t = await tokenP; if (t instanceof Error) throw t;
      const ev = await gcalApi('POST', '', gcalEvento(datos), { sendUpdates: 'all', conferenceDataVersion: datos.meet ? 1 : 0 });
      const cambios = { gcal_event_id: ev.id, gcal_link: ev.htmlLink || null };
      if (tipo === 'comite' && ev.hangoutLink && !obj.enlace) cambios.enlace = ev.hangoutLink;
      await sbFetch(tabla, 'PATCH', cambios, `?id=eq.${encodeURIComponent(obj.id)}`);
      Object.assign(obj, cambios);
      showNotif(ok + ' · 📅 invitación de Google Calendar enviada');
      cmCerrar(); renderComite(null, true); return;
    } catch (e) {
      console.warn('[comite] Google Calendar', e);
      showNotif('Se guardó en la plataforma, pero Google Calendar no respondió: ' + e.message, 'error');
    }
  }
  showNotif(ok);
  renderComite(null, true);
  if (!conGcal) { cmCerrar(); return; }
  cmModal('📅 Enviar a Google Calendar', `
    <div class="text-sm" style="margin-bottom:10px">Quedó guardado en la plataforma. Abre Google Calendar con el evento ya diligenciado y pulsa <b>Guardar</b>: Google enviará la invitación a ${datos.invitados.length} persona(s)${tipo === 'comite' ? ' (agrega Google Meet si la reunión es virtual)' : ''}.</div>
    <div class="info-box" style="font-size:12px;margin-bottom:12px"><b>${VZ.esc(datos.titulo)}</b><br>${cmFecha(datos.fecha)}${datos.hora ? ' · ' + datos.hora.slice(0, 5) : ''}<br>Invitados: ${VZ.esc(datos.invitados.join(', '))}</div>
    <div class="flex gap-3"><button class="btn btn-ghost" style="flex:1" onclick="cmCerrar()">Cerrar</button>
      <a class="btn btn-primary" style="flex:1;text-align:center" href="${VZ.esc(gcalPlantilla(datos))}" target="_blank" rel="noopener" onclick="setTimeout(cmCerrar, 300)">📅 Abrir en Google Calendar</a></div>`, 560);
}

// ═══════════════════════════════════════════════════════════════
// AGENDAR COMITÉ
// ═══════════════════════════════════════════════════════════════
function cmFormComite(id) {
  if (!cmEsAdmin()) return;
  const m = id ? cmComite(id) : null;
  const ult = CM.comites.filter(x => x.estado !== 'cancelado')[0];
  const fechaDef = m?.fecha || cmHabil(ult && ult.fecha >= cmHoy() ? cmSumarDias(ult.fecha, 14) : cmSumarDias(cmHoy(), 7));
  const abiertos = CM.comps.filter(cmAbierto).length;
  const agendaDef = m ? (m.agenda || '') : `1. Revisión de compromisos anteriores (${abiertos} abiertos)\n2. Indicadores de cada área\n3. Temas varios\n4. Nuevos compromisos`;
  const invit = m ? m.invitados.map(i => i.user_id) : CM.lideres.map(l => l.user_id);
  cmModal(m ? '📅 Reprogramar comité' : '📅 Agendar próximo Comité de Líderes', `
    <div class="form-row">
      <div class="form-group"><label class="form-label">Fecha *</label><input type="date" class="form-input" id="cm-fecha" value="${fechaDef}"></div>
      <div class="form-group"><label class="form-label">Hora *</label><input type="time" class="form-input" id="cm-hora" value="${(m?.hora || '08:00').slice(0, 5)}"></div>
      <div class="form-group"><label class="form-label">Duración</label><select class="form-select" id="cm-dur">${[30, 60, 90, 120, 180].map(d => `<option value="${d}" ${(m?.duracion_min || 60) === d ? 'selected' : ''}>${d < 60 ? d + ' min' : d / 60 + ' h'}</option>`).join('')}</select></div>
    </div>
    <div class="form-group"><label class="form-label">Lugar</label><input class="form-input" id="cm-lugar" value="${VZ.esc(m?.lugar || '')}" placeholder="Sala de juntas / virtual"></div>
    <div class="form-group"><label class="form-label">Agenda</label><textarea class="form-textarea" id="cm-agenda" rows="4">${VZ.esc(agendaDef)}</textarea></div>
    <div class="form-group"><label class="form-label">Invitados <span class="text-xs text-muted">(todos los líderes de área por defecto)</span></label>${cmChecklistLideres('cmi', invit)}</div>
    ${m ? '' : `<label class="text-sm" style="display:flex;gap:8px;align-items:flex-start;margin:6px 0 12px;cursor:pointer"><input type="checkbox" id="cm-gcal" checked> <span>📅 ${gcalConfigurado() ? 'Crear la reunión en Google Calendar con Google Meet e invitar a los líderes' : 'Abrir Google Calendar con la reunión lista para guardar e invitar a los líderes'}</span></label>`}
    <div class="flex gap-3"><button class="btn btn-ghost" style="flex:1" onclick="cmCerrar()">Cancelar</button>
      <button class="btn btn-primary" style="flex:1" id="cm-btn" onclick="cmGuardarComite(${m ? `'${m.id}'` : ''})">📅 ${m ? 'Guardar cambios' : 'Agendar comité'}</button></div>`, 700);
}
window.cmFormComite = cmFormComite;

async function cmGuardarComite(id) {
  const fecha = document.getElementById('cm-fecha').value, hora = document.getElementById('cm-hora').value;
  const invitados = cmMarcados('cmi');
  if (!fecha || !hora) { showNotif('Indica la fecha y la hora del comité', 'error'); return; }
  if (!invitados.length) { showNotif('Elige al menos un invitado', 'error'); return; }
  const datos = { fecha, hora, duracion_min: Number(document.getElementById('cm-dur').value) || 60, lugar: document.getElementById('cm-lugar').value.trim(),
    agenda: document.getElementById('cm-agenda').value.trim(), invitados, actualizado_por: SC.user?.name || '' };
  if (id) {   // reprogramar
    const m = cmComite(id); if (!m) return;
    const tokenP = m.gcal_event_id && gcalConfigurado() ? gcalToken().catch(e => e) : null;
    const r = await sbFetch('comites', 'PATCH', datos, `?id=eq.${encodeURIComponent(id)}`); if (r === null) return;
    Object.assign(m, datos);
    if (tokenP) {
      try { const t = await tokenP; if (t instanceof Error) throw t;
        const ev = gcalEvento(cmDatosEventoComite(m));
        await gcalApi('PATCH', '/' + encodeURIComponent(m.gcal_event_id), { start: ev.start, end: ev.end, location: ev.location, description: ev.description, attendees: ev.attendees }, { sendUpdates: 'all' });
        showNotif('📅 Comité reprogramado · Google Calendar actualizado'); cmCerrar(); renderComite(null, true); return;
      } catch (e) { console.warn(e); showNotif('Se guardó, pero no se pudo actualizar Google Calendar: ' + e.message, 'error'); }
    }
    showNotif('📅 Comité reprogramado · los invitados fueron notificados'); cmCerrar(); renderComite(null, true); return;
  }
  const conGcal = document.getElementById('cm-gcal').checked;
  const tokenP = conGcal && gcalConfigurado() ? gcalToken().catch(e => e) : null;
  const btn = document.getElementById('cm-btn'); if (btn) btn.disabled = true;
  const fila = { id: cmId('cm'), ...datos, estado: 'programado', asistentes: [], creado_por: SC.user?.name || '', creado_por_id: SC.user?.id || null };
  const r = await sbFetch('comites', 'POST', fila);
  if (r === null) { if (btn) btn.disabled = false; return; }
  CM.comites.unshift(fila); CM.comites.sort((a, b) => b.fecha.localeCompare(a.fecha));
  if (typeof registrarAuditoria === 'function') registrarAuditoria('crear', 'comite', fila.id, `Comité ${fecha} ${hora}`);
  await cmTrasGuardar('comite', fila, conGcal, tokenP);
}
window.cmGuardarComite = cmGuardarComite;

// ═══════════════════════════════════════════════════════════════
// CAMBIOS DE ESTADO · Cumplido · Retrasado · Reagendar · Incumplido
// ═══════════════════════════════════════════════════════════════
function cmCambiarEstado(id, estado) {
  const c = CM.comps.find(x => x.id === id); if (!c || !cmEsAdmin()) return;
  const e = CM_EST[estado];
  cmModal(`${e.icon} ${estado === 'reagendado' ? 'Reagendar compromiso' : 'Marcar como ' + e.t.toLowerCase()}`, `
    <div class="text-sm" style="margin-bottom:6px"><b>${VZ.esc(c.titulo)}</b></div>
    <div class="text-xs text-muted" style="margin-bottom:10px">${VZ.esc((c.responsables || []).map(r => r.nombre).join(', '))} · fecha actual ${c.fecha_compromiso}</div>
    ${estado === 'reagendado' ? `<div class="form-group"><label class="form-label">Nueva fecha *</label><input type="date" class="form-input" id="cs-fecha" value="${cmSumarDias(c.fecha_compromiso < cmHoy() ? cmHoy() : c.fecha_compromiso, 7)}"></div>` : ''}
    <div class="form-group"><label class="form-label">${estado === 'reagendado' ? 'Motivo del reagendamiento *' : estado === 'cumplido' ? 'Evidencia / comentario' : 'Comentario *'}</label><textarea class="form-textarea" id="cs-nota" rows="3"></textarea></div>
    ${c.gcal_event_id && gcalConfigurado() ? `<div class="text-xs text-muted" style="margin-bottom:10px">📅 También se actualizará el evento de Google Calendar${estado === 'reagendado' ? ' y se avisará a los responsables' : ''}.</div>` : ''}
    <div class="flex gap-3"><button class="btn btn-ghost" style="flex:1" onclick="cmCerrar()">Cancelar</button>
      <button class="btn btn-primary" style="flex:1" onclick="cmConfirmarEstado('${id}','${estado}')">Confirmar</button></div>`, 520);
}
window.cmCambiarEstado = cmCambiarEstado;

async function cmConfirmarEstado(id, estado, notaDirecta, fechaDirecta) {
  const c = CM.comps.find(x => x.id === id); if (!c) return false;
  const desdeModal = notaDirecta === undefined;
  const nota = (desdeModal ? (document.getElementById('cs-nota')?.value || '') : notaDirecta).trim();
  const nuevaFecha = estado === 'reagendado' ? (desdeModal ? document.getElementById('cs-fecha')?.value : fechaDirecta) : null;
  if (estado === 'reagendado' && !nuevaFecha) { showNotif('Elige la nueva fecha', 'error'); return false; }
  if (estado !== 'cumplido' && !nota) { showNotif('Escribe el comentario o motivo', 'error'); return false; }
  const tokenP = c.gcal_event_id && gcalConfigurado() ? gcalToken().catch(e => e) : null;
  const hist = [...(c.historial || []), { fecha: new Date().toISOString(), de: c.estado, a: estado, por: SC.user?.name || '', nota, ...(nuevaFecha ? { fecha_anterior: c.fecha_compromiso, nueva_fecha: nuevaFecha } : {}) }];
  const cambios = { estado, historial: hist, actualizado_por: SC.user?.name || '', ...(nuevaFecha ? { fecha_compromiso: nuevaFecha } : {}) };
  const r = await sbFetch('comite_compromisos', 'PATCH', cambios, `?id=eq.${encodeURIComponent(id)}`);
  if (r === null) return false;
  Object.assign(c, cambios);
  let msg = { cumplido: '✅ Compromiso cumplido', retrasado: '⏰ Marcado como retrasado', reagendado: `📅 Reagendado para el ${nuevaFecha}`, incumplido: '❌ Marcado como incumplido' }[estado];
  if (tokenP) {
    try { const t = await tokenP; if (t instanceof Error) throw t;
      const etiqueta = { cumplido: '[✅ Cumplido] ', incumplido: '[❌ Incumplido] ', retrasado: '[⏰ Retrasado] ', reagendado: '' }[estado];
      const patch = { summary: etiqueta + cmDatosEventoComp(c).titulo };
      if (nuevaFecha) { patch.start = { date: nuevaFecha }; patch.end = { date: cmSumarDias(nuevaFecha, 1) }; }
      await gcalApi('PATCH', '/' + encodeURIComponent(c.gcal_event_id), patch, { sendUpdates: nuevaFecha ? 'all' : 'none' });
      msg += ' · Google Calendar actualizado';
    } catch (e) { console.warn(e); msg += ' · (no se pudo actualizar Google Calendar)'; }
  }
  showNotif(msg);
  if (desdeModal) {
    renderComite(null, true);
    if (nuevaFecha && !(c.gcal_event_id && gcalConfigurado())) {   // sin integración: ofrecer el evento con la nueva fecha
      cmModal('📅 Nueva fecha en Google Calendar', `<div class="text-sm" style="margin-bottom:12px">Para que los responsables tengan la nueva fecha en su calendario, abre el evento prellenado y pulsa <b>Guardar</b>.</div>
        <div class="flex gap-3"><button class="btn btn-ghost" style="flex:1" onclick="cmCerrar()">No, gracias</button>
        <a class="btn btn-primary" style="flex:1;text-align:center" href="${VZ.esc(gcalPlantilla(cmDatosEventoComp(c)))}" target="_blank" rel="noopener" onclick="setTimeout(cmCerrar,300)">📅 Abrir en Google Calendar</a></div>`, 520);
    } else cmCerrar();
  }
  return true;
}
window.cmConfirmarEstado = cmConfirmarEstado;

// Reporte de avance (responsable)
function cmAvance(id) {
  const c = CM.comps.find(x => x.id === id); if (!c) return;
  cmModal('📝 Reportar avance', `<div class="text-sm" style="margin-bottom:8px"><b>${VZ.esc(c.titulo)}</b> · entrega ${c.fecha_compromiso}</div>
    <div class="form-group"><label class="form-label">Avance / estado actual *</label><textarea class="form-textarea" id="ca-txt" rows="4">${VZ.esc(c.avance || '')}</textarea></div>
    <div class="text-xs text-muted" style="margin-bottom:10px">Gerencia recibe un aviso. El cambio de estado (cumplido, reagendado…) lo registra la secretaría del comité.</div>
    <div class="flex gap-3"><button class="btn btn-ghost" style="flex:1" onclick="cmCerrar()">Cancelar</button>
      <button class="btn btn-primary" style="flex:1" onclick="cmGuardarAvance('${id}')">Guardar avance</button></div>`, 520);
}
async function cmGuardarAvance(id) {
  const c = CM.comps.find(x => x.id === id); const txt = document.getElementById('ca-txt').value.trim();
  if (!c || !txt) { showNotif('Describe el avance', 'error'); return; }
  const r = await sbFetch('comite_compromisos', 'PATCH', { avance: txt, actualizado_por: SC.user?.name || '' }, `?id=eq.${encodeURIComponent(id)}`);
  if (r === null) return;
  c.avance = txt; showNotif('📝 Avance registrado · Gerencia fue notificada'); cmCerrar(); renderComite(null, true);
}
window.cmAvance = cmAvance; window.cmGuardarAvance = cmGuardarAvance;

// ─── Detalle del compromiso ─────────────────────────────────
function cmVer(id) {
  const c = CM.comps.find(x => x.id === id); if (!c) return;
  const e = CM_EST[c.estado] || {}, [pt, pc] = CM_PRIO[c.prioridad] || CM_PRIO.media, com = cmComite(c.comite_id);
  const hist = (c.historial || []).slice().reverse().map(h => `<div style="display:flex;gap:10px;padding:6px 0;border-bottom:1px solid #eef1f7;font-size:12px">
    <span style="white-space:nowrap" class="text-muted">${h.fecha ? new Date(h.fecha).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' }) : ''}</span>
    <span style="flex:1">${CM_EST[h.a]?.icon || ''} <b>${CM_EST[h.a]?.t || VZ.esc(h.a || '')}</b>${h.nueva_fecha ? ` · ${VZ.esc(h.fecha_anterior || '')} → <b>${VZ.esc(h.nueva_fecha)}</b>` : ''}${h.nota ? ` — ${VZ.esc(h.nota)}` : ''}</span>
    <span class="text-muted">${VZ.esc(h.por || '')}</span></div>`).join('');
  cmModal(`🤝 ${c.titulo}`, `
    <div class="vz-card-meta" style="margin-bottom:10px"><span class="vz-chip c-${e.c}">${e.icon} ${e.t}</span><span class="vz-chip c-${pc}">Prioridad ${pt}</span>
      <span class="vz-chip ${cmVencido(c) ? 'c-red' : ''}">📅 ${cmFecha(c.fecha_compromiso)}</span>
      ${c.fecha_original && c.fecha_original !== c.fecha_compromiso ? `<span class="vz-chip c-purple">Fecha original ${c.fecha_original}</span>` : ''}
      ${com ? `<span class="vz-chip">Comité ${com.fecha}</span>` : ''}</div>
    ${c.descripcion ? `<div class="text-sm" style="white-space:pre-wrap;margin-bottom:10px">${VZ.esc(c.descripcion)}</div>` : ''}
    <div style="font-weight:700;font-size:12px;color:var(--navy);margin:6px 0">Responsables</div>
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">${(c.responsables || []).map(r => `<span class="vz-chip c-blue" title="${VZ.esc(r.email || '')}">👤 ${VZ.esc(r.nombre)}</span>`).join('')}</div>
    ${c.avance ? `<div class="info-box" style="font-size:12px;margin-bottom:10px"><b>Último avance:</b> ${VZ.esc(c.avance)}</div>` : ''}
    <div class="flex gap-2" style="flex-wrap:wrap;margin-bottom:12px">${cmAcciones(c).replace(/<button[^>]*cmEliminar[^>]*>🗑<\/button>/, '')}
      ${c.gcal_link ? `<a class="btn btn-ghost btn-sm" href="${VZ.esc(c.gcal_link)}" target="_blank" rel="noopener">📅 Ver en Google Calendar</a>`
        : `<a class="btn btn-ghost btn-sm" href="${VZ.esc(gcalPlantilla(cmDatosEventoComp(c)))}" target="_blank" rel="noopener">📅 Agregar a Google Calendar</a>`}
      ${cmEsAdmin() ? `<button class="btn btn-ghost btn-sm" onclick="cmEliminar('${c.id}')">🗑 Eliminar</button>` : ''}</div>
    <div style="font-weight:700;font-size:12px;color:var(--navy);margin:6px 0">Historial</div>${hist || '<div class="text-xs text-muted">Sin cambios registrados.</div>'}
    <div class="text-xs text-muted" style="margin-top:8px">Creado por ${VZ.esc(c.creado_por || '')}</div>`, 700);
}
window.cmVer = cmVer;
async function cmEliminar(id) {
  const c = CM.comps.find(x => x.id === id);
  if (!cmEsAdmin()) { showNotif('Solo RRHH, Gerencia o el Super Admin eliminan compromisos', 'error'); return; }
  if (!c || !confirm(`¿Eliminar el compromiso "${c.titulo}"?\n\nSe borra también su historial${c.gcal_event_id ? ' y el evento de Google Calendar' : ''}. Esta acción no se puede deshacer.`)) return;
  const tokenP = c?.gcal_event_id && gcalConfigurado() ? gcalToken().catch(e => e) : null;
  const r = await sbFetch('comite_compromisos', 'DELETE', null, `?id=eq.${encodeURIComponent(id)}`); if (r === null) return;
  CM.comps = CM.comps.filter(x => x.id !== id);
  if (tokenP) { try { const t = await tokenP; if (!(t instanceof Error)) await gcalApi('DELETE', '/' + encodeURIComponent(c.gcal_event_id), null, { sendUpdates: 'all' }); } catch (e) { console.warn(e); } }
  if (typeof registrarAuditoria === 'function') registrarAuditoria('eliminar', 'compromiso_comite', id, c.titulo);
  showNotif('🗑 Compromiso eliminado'); cmCerrar(); renderComite(null, true);
}
window.cmEliminar = cmEliminar;

// ═══════════════════════════════════════════════════════════════
// REUNIÓN: detalle, revisión de compromisos anteriores y acta
// ═══════════════════════════════════════════════════════════════
function cmVerComite(id) {
  const m = cmComite(id); if (!m) return;
  const cs = CM.comps.filter(c => c.comite_id === id);
  cmModal(`🤝 Comité de Líderes · ${cmFecha(m.fecha)}`, `
    <div class="vz-card-meta" style="margin-bottom:10px"><span class="vz-chip c-blue">${m.hora ? '🕗 ' + m.hora.slice(0, 5) : 'Sin hora'} · ${m.duracion_min} min</span>
      <span class="vz-chip">${VZ.esc(m.lugar || 'Sin lugar')}</span><span class="vz-chip c-${m.estado === 'realizado' ? 'green' : m.estado === 'cancelado' ? 'slate' : 'blue'}">${m.estado}</span></div>
    ${m.agenda ? `<div style="font-weight:700;font-size:12px;color:var(--navy);margin:6px 0">Agenda</div><div class="text-sm" style="white-space:pre-wrap;margin-bottom:10px">${VZ.esc(m.agenda)}</div>` : ''}
    <div style="font-weight:700;font-size:12px;color:var(--navy);margin:6px 0">Invitados (${m.invitados.length})</div>
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">${m.invitados.map(i => `<span class="vz-chip ${m.asistentes.includes(i.user_id) ? 'c-green' : ''}" title="${VZ.esc(i.email || '')}">${m.asistentes.includes(i.user_id) ? '✔ ' : ''}${VZ.esc(i.nombre)}</span>`).join('')}</div>
    <div style="font-weight:700;font-size:12px;color:var(--navy);margin:6px 0">Compromisos de este comité (${cs.length})</div>
    ${cs.length ? cs.map(c => `<div style="display:flex;gap:8px;font-size:12px;padding:5px 0;border-bottom:1px solid #eef1f7;cursor:pointer" onclick="cmVer('${c.id}')"><span style="flex:1">${VZ.esc(c.titulo)}</span><span class="text-muted">${c.fecha_compromiso}</span><span class="vz-chip c-${CM_EST[c.estado]?.c}">${CM_EST[c.estado]?.t}</span></div>`).join('') : '<div class="text-xs text-muted">Sin compromisos.</div>'}
    ${m.acta ? `<div style="font-weight:700;font-size:12px;color:var(--navy);margin:12px 0 6px">Acta</div><div class="text-sm" style="white-space:pre-wrap">${VZ.esc(m.acta)}</div>` : ''}
    <div class="flex gap-2 mt-3" style="flex-wrap:wrap">
      ${m.enlace ? `<a class="btn btn-ghost btn-sm" href="${VZ.esc(m.enlace)}" target="_blank" rel="noopener">🎥 Unirse a la reunión</a>` : ''}
      ${m.gcal_link ? `<a class="btn btn-ghost btn-sm" href="${VZ.esc(m.gcal_link)}" target="_blank" rel="noopener">📅 Ver en Google Calendar</a>` : `<a class="btn btn-ghost btn-sm" href="${VZ.esc(gcalPlantilla(cmDatosEventoComite(m)))}" target="_blank" rel="noopener">📅 Agregar a Google Calendar</a>`}
      <button class="btn btn-ghost btn-sm" onclick="cmActa('${m.id}')">📄 Acta imprimible</button>
      ${cmEsAdmin() && m.estado === 'programado' ? `<button class="btn btn-ghost btn-sm" onclick="cmRevision('${m.id}')">📋 Revisar compromisos</button>
        <button class="btn btn-ghost btn-sm" onclick="cmFormComite('${m.id}')">✏️ Reprogramar</button>
        <button class="btn btn-ghost btn-sm" onclick="cmCancelarComite('${m.id}')">🚫 Cancelar</button>` : ''}
      ${cmEsAdmin() && m.estado !== 'cancelado' ? `<button class="btn btn-primary btn-sm" onclick="cmCerrarComite('${m.id}')">${m.estado === 'realizado' ? '✏️ Editar acta' : '✅ Registrar como realizado'}</button>` : ''}
    </div>`, 760);
}
window.cmVerComite = cmVerComite;

// Revisión en la reunión: compromisos abiertos con el cambio de estado en la misma fila
function cmRevision(comiteId) {
  if (!cmEsAdmin()) return;
  const abiertos = CM.comps.filter(cmAbierto).sort((a, b) => a.fecha_compromiso.localeCompare(b.fecha_compromiso));
  const fila = c => `<div id="rv-${c.id}" style="border:1px solid #e5e9f2;border-left:4px solid ${cmVencido(c) ? '#dc2626' : '#2563eb'};border-radius:8px;padding:10px;margin-bottom:8px">
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b style="flex:1;font-size:13px">${VZ.esc(c.titulo)}</b>
      <span class="vz-chip c-${CM_EST[c.estado].c}">${CM_EST[c.estado].t}</span><span class="vz-chip ${cmVencido(c) ? 'c-red' : ''}">📅 ${c.fecha_compromiso}</span></div>
    <div class="text-xs text-muted" style="margin:3px 0 6px">${VZ.esc((c.responsables || []).map(r => r.nombre).join(', '))}${c.avance ? ' · Avance: ' + VZ.esc(c.avance) : ''}</div>
    <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
      <input class="form-input" id="rv-nota-${c.id}" placeholder="Comentario / motivo" style="flex:1;min-width:200px;padding:6px 8px;font-size:12px">
      <input type="date" class="form-input" id="rv-fecha-${c.id}" value="${cmSumarDias(c.fecha_compromiso < cmHoy() ? cmHoy() : c.fecha_compromiso, 7)}" style="width:150px;padding:6px 8px;font-size:12px" title="Nueva fecha si se reagenda">
      <button class="btn btn-ghost btn-sm" onclick="cmRevAplicar('${c.id}','cumplido')">✅ Cumplido</button>
      <button class="btn btn-ghost btn-sm" onclick="cmRevAplicar('${c.id}','retrasado')">⏰ Retrasado</button>
      <button class="btn btn-ghost btn-sm" onclick="cmRevAplicar('${c.id}','reagendado')">📅 Reagendar</button>
      <button class="btn btn-ghost btn-sm" onclick="cmRevAplicar('${c.id}','incumplido')">❌ Incumplido</button></div></div>`;
  const m = cmComite(comiteId);
  cmModal(`📋 Revisión de compromisos${m ? ' · comité ' + m.fecha : ''}`, `
    <div class="text-xs text-muted" style="margin-bottom:10px">${abiertos.length} compromiso(s) abiertos, los vencidos primero. Para reagendar, elige la nueva fecha antes de pulsar 📅.</div>
    ${abiertos.length ? abiertos.map(fila).join('') : VZ.empty('No hay compromisos abiertos. 🎉')}
    <div class="flex gap-3 mt-3"><button class="btn btn-ghost" style="flex:1" onclick="cmCerrar();renderComite(null,true)">Cerrar</button>
      ${m && m.estado === 'programado' ? `<button class="btn btn-primary" style="flex:1" onclick="cmCerrarComite('${m.id}')">✅ Registrar comité como realizado</button>` : ''}</div>`, 860);
}
window.cmRevision = cmRevision;
async function cmRevAplicar(id, estado) {
  const nota = (document.getElementById('rv-nota-' + id)?.value || '').trim() || (estado === 'cumplido' ? 'Revisado en comité' : '');
  const fecha = document.getElementById('rv-fecha-' + id)?.value;
  if (estado !== 'cumplido' && !nota) { showNotif('Escribe el comentario o motivo en la fila', 'error'); document.getElementById('rv-nota-' + id)?.focus(); return; }
  const ok = await cmConfirmarEstado(id, estado, nota, fecha);
  if (!ok) return;
  const el = document.getElementById('rv-' + id), c = CM.comps.find(x => x.id === id);
  if (el && c) el.outerHTML = `<div style="border:1px solid #e5e9f2;border-radius:8px;padding:8px 10px;margin-bottom:8px;background:#f8fafd;font-size:12px">${CM_EST[estado].icon} <b>${VZ.esc(c.titulo)}</b> → ${CM_EST[estado].t}${estado === 'reagendado' ? ' para el ' + c.fecha_compromiso : ''}</div>`;
}
window.cmRevAplicar = cmRevAplicar;

function cmCerrarComite(id) {
  const m = cmComite(id); if (!m || !cmEsAdmin()) return;
  cmModal('✅ Registrar comité realizado', `
    <div class="form-group"><label class="form-label">Asistentes</label>
      <div style="max-height:180px;overflow:auto;border:1px solid #e5e9f2;border-radius:8px;padding:6px">${m.invitados.map(i => `<label style="display:flex;gap:8px;padding:4px 6px;font-size:12px;cursor:pointer"><input type="checkbox" class="cma-chk" value="${i.user_id}" ${m.asistentes.length ? (m.asistentes.includes(i.user_id) ? 'checked' : '') : 'checked'}> ${VZ.esc(i.nombre)}</label>`).join('')}</div></div>
    <div class="form-group"><label class="form-label">Acta / conclusiones</label><textarea class="form-textarea" id="cma-acta" rows="6" placeholder="Temas tratados, decisiones y conclusiones">${VZ.esc(m.acta || '')}</textarea></div>
    <div class="text-xs text-muted" style="margin-bottom:10px">Los compromisos nuevos se crean con “+ Compromiso”; las revisiones con 📋 quedan en el historial de cada uno.</div>
    <div class="flex gap-3"><button class="btn btn-ghost" style="flex:1" onclick="cmCerrar()">Cancelar</button>
      <button class="btn btn-primary" style="flex:1" onclick="cmGuardarCierre('${id}')">Guardar</button></div>`, 620);
}
async function cmGuardarCierre(id) {
  const m = cmComite(id); if (!m) return;
  const cambios = { estado: 'realizado', acta: document.getElementById('cma-acta').value.trim(), asistentes: [...document.querySelectorAll('.cma-chk:checked')].map(c => c.value), actualizado_por: SC.user?.name || '' };
  const r = await sbFetch('comites', 'PATCH', cambios, `?id=eq.${encodeURIComponent(id)}`); if (r === null) return;
  Object.assign(m, cambios); showNotif('✅ Comité registrado como realizado');
  cmCerrar(); renderComite(null, true);
  if (!cmProximo() && confirm('¿Quieres agendar ahora el próximo Comité de Líderes?')) cmFormComite();
}
async function cmCancelarComite(id) {
  const m = cmComite(id); if (!m || !confirm('¿Cancelar este comité? Los invitados recibirán un aviso.')) return;
  const tokenP = m.gcal_event_id && gcalConfigurado() ? gcalToken().catch(e => e) : null;
  const r = await sbFetch('comites', 'PATCH', { estado: 'cancelado', actualizado_por: SC.user?.name || '' }, `?id=eq.${encodeURIComponent(id)}`); if (r === null) return;
  m.estado = 'cancelado';
  if (tokenP) { try { const t = await tokenP; if (t instanceof Error) throw t; await gcalApi('DELETE', '/' + encodeURIComponent(m.gcal_event_id), null, { sendUpdates: 'all' }); } catch (e) { console.warn(e); } }
  showNotif('🚫 Comité cancelado'); cmCerrar(); renderComite(null, true);
}
window.cmCerrarComite = cmCerrarComite; window.cmGuardarCierre = cmGuardarCierre; window.cmCancelarComite = cmCancelarComite;

// ═══════════════════════════════════════════════════════════════
// INFORMES
// ═══════════════════════════════════════════════════════════════
const cmCss = `body{font-family:Arial,sans-serif;color:#0d1a3a;margin:28px;font-size:12px}h1{font-size:20px;margin:0}h2{font-size:14px;margin:20px 0 8px;color:#111f4d}.sub{color:#64748b;margin:4px 0 14px}
  table{width:100%;border-collapse:collapse}th,td{border-bottom:1px solid #e5e7eb;padding:6px 8px;text-align:left;vertical-align:top}th{background:#f1f5f9;font-size:10px;text-transform:uppercase;color:#475569}
  .tiles{display:flex;gap:10px;flex-wrap:wrap}.t{flex:1;min-width:110px;border:1px solid #e5e7eb;border-left:4px solid #111f4d;border-radius:8px;padding:8px 12px}.t b{display:block;font-size:20px}
  .firma{display:flex;gap:40px;margin-top:50px}.firma div{flex:1;border-top:1px solid #0d1a3a;padding-top:6px;text-align:center}pre{white-space:pre-wrap;font-family:inherit}@media print{button{display:none}}`;
function cmVentana(titulo, html) {
  const w = window.open('', '_blank'); if (!w) { showNotif('Permite las ventanas emergentes para ver el informe', 'error'); return; }
  w.document.write(`<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>${VZ.esc(titulo)}</title><style>${cmCss}</style></head><body>
    <button onclick="window.print()" style="float:right;padding:8px 14px">🖨️ Imprimir / Guardar PDF</button>${html}</body></html>`);
  w.document.close();
}
const cmFilaComp = c => `<tr><td>${VZ.esc(c.titulo)}</td><td>${VZ.esc((c.responsables || []).map(r => r.nombre).join(', '))}</td><td>${c.fecha_compromiso}${c.fecha_original && c.fecha_original !== c.fecha_compromiso ? ` (orig. ${c.fecha_original})` : ''}</td>
  <td>${CM_EST[c.estado]?.t || VZ.esc(c.estado)}</td><td>${VZ.esc(((c.historial || []).slice(-1)[0] || {}).nota || c.avance || '')}</td></tr>`;
const cmTablaComp = L => `<table><thead><tr><th>Compromiso</th><th>Responsables</th><th>Fecha</th><th>Estado</th><th>Último comentario</th></tr></thead><tbody>${L.map(cmFilaComp).join('') || '<tr><td colspan="5">Sin compromisos</td></tr>'}</tbody></table>`;

function cmActa(id) {
  const m = cmComite(id); if (!m) return;
  const nuevos = CM.comps.filter(c => c.comite_id === id);
  const revisados = CM.comps.filter(c => c.comite_id !== id && (c.historial || []).some(h => h.fecha && h.fecha.slice(0, 10) === m.fecha && h.de));
  const asis = m.invitados.filter(i => m.asistentes.includes(i.user_id)), aus = m.invitados.filter(i => !m.asistentes.includes(i.user_id));
  cmVentana(`Acta Comité de Líderes ${m.fecha}`, `
    <h1>Acta · Comité de Líderes</h1><div class="sub">${cmFecha(m.fecha)}${m.hora ? ' · ' + m.hora.slice(0, 5) : ''} · ${VZ.esc(m.lugar || '')} · Estado: ${m.estado}</div>
    <h2>Asistentes (${asis.length})</h2><div>${asis.map(i => VZ.esc(i.nombre)).join(' · ') || (m.estado === 'realizado' ? '—' : 'Por registrar')}</div>
    ${aus.length && m.estado === 'realizado' ? `<h2>Ausentes (${aus.length})</h2><div>${aus.map(i => VZ.esc(i.nombre)).join(' · ')}</div>` : ''}
    ${m.agenda ? `<h2>Agenda</h2><pre>${VZ.esc(m.agenda)}</pre>` : ''}
    <h2>Revisión de compromisos anteriores (${revisados.length})</h2>${cmTablaComp(revisados)}
    <h2>Compromisos adquiridos en este comité (${nuevos.length})</h2>${cmTablaComp(nuevos)}
    ${m.acta ? `<h2>Conclusiones</h2><pre>${VZ.esc(m.acta)}</pre>` : ''}
    <div class="firma"><div>Gerencia</div><div>Secretaría del comité</div></div>`);
}
window.cmActa = cmActa;

function cmInforme() {
  const L = cmFiltrados(), cerr = L.filter(c => ['cumplido', 'incumplido'].includes(c.estado)), cu = L.filter(c => c.estado === 'cumplido').length;
  const porLider = {};
  L.forEach(c => (c.responsables || []).forEach(r => { const k = r.nombre || r.email; porLider[k] = porLider[k] || { t: 0, ab: 0, ve: 0, cu: 0, in: 0, re: 0 };
    const p = porLider[k]; p.t++; if (cmAbierto(c)) p.ab++; if (cmVencido(c)) p.ve++; if (c.estado === 'cumplido') p.cu++; if (c.estado === 'incumplido') p.in++; if (c.estado === 'reagendado') p.re++; }));
  const prox = cmProximo();
  cmVentana('Informe Comité de Líderes', `
    <h1>Informe de compromisos · Comité de Líderes</h1><div class="sub">Generado ${new Date().toLocaleString('es-CO')} · ${VZ.esc(SC.user?.name || '')}${prox ? ' · Próximo comité: ' + cmFecha(prox.fecha) : ''}</div>
    <div class="tiles"><div class="t">Abiertos<b>${L.filter(cmAbierto).length}</b></div><div class="t" style="border-left-color:#dc2626">Vencidos<b>${L.filter(cmVencido).length}</b></div>
      <div class="t" style="border-left-color:#16a34a">Cumplimiento<b>${cerr.length ? Math.round(cu / cerr.length * 100) + '%' : '—'}</b></div><div class="t" style="border-left-color:#7c3aed">Reagendados<b>${L.filter(c => c.estado === 'reagendado').length}</b></div>
      <div class="t" style="border-left-color:#dc2626">Incumplidos<b>${L.filter(c => c.estado === 'incumplido').length}</b></div></div>
    <h2>Por líder</h2><table><thead><tr><th>Líder</th><th>Total</th><th>Abiertos</th><th>Vencidos</th><th>Reagendados</th><th>Cumplidos</th><th>Incumplidos</th><th>Cumplimiento</th></tr></thead>
    <tbody>${Object.entries(porLider).sort((a, b) => b[1].ve - a[1].ve).map(([k, p]) => `<tr><td><b>${VZ.esc(k)}</b></td><td>${p.t}</td><td>${p.ab}</td><td style="${p.ve ? 'color:#dc2626;font-weight:700' : ''}">${p.ve}</td><td>${p.re}</td><td>${p.cu}</td><td>${p.in}</td><td>${p.cu + p.in ? Math.round(p.cu / (p.cu + p.in) * 100) + '%' : '—'}</td></tr>`).join('') || '<tr><td colspan="8">Sin datos</td></tr>'}</tbody></table>
    <h2>Compromisos abiertos</h2>${cmTablaComp(L.filter(cmAbierto).sort((a, b) => a.fecha_compromiso.localeCompare(b.fecha_compromiso)))}
    <h2>Compromisos cerrados</h2>${cmTablaComp(L.filter(c => !cmAbierto(c)))}`);
}
function cmCSV() {
  const q = s => `"${String(s ?? '').replace(/"/g, '""')}"`;
  const filas = [['Compromiso', 'Detalle', 'Responsables', 'Correos', 'Comité', 'Fecha', 'Fecha original', 'Estado', 'Prioridad', 'Avance', 'Último comentario', 'Creado por'].map(q).join(';'),
    ...cmFiltrados().map(c => [c.titulo, c.descripcion, (c.responsables || []).map(r => r.nombre).join(' | '), (c.responsables || []).map(r => r.email).join(' | '), cmComite(c.comite_id)?.fecha || '',
      c.fecha_compromiso, c.fecha_original, CM_EST[c.estado]?.t, c.prioridad, c.avance, ((c.historial || []).slice(-1)[0] || {}).nota, c.creado_por].map(q).join(';'))];
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + filas.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  a.download = `Comite_lideres_compromisos_${cmHoy()}.csv`; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
window.cmInforme = cmInforme; window.cmCSV = cmCSV;
window.CM = CM;
