// ═══════════════════════════════════════════════════════════════
// SPECIAL RRHH · FICHA DEL EMPLEADO: VALIDACIÓN Y DATOS OBLIGATORIOS
//   · Completitud: % de la ficha diligenciada, qué falta y alertas de
//     datos dudosos (correo, celular, salario bajo el mínimo…).
//   · Datos personales y de emergencia (estado civil, hijos, contacto…).
//   · Foto obligatoria al iniciar sesión (y la foto ahora sí se guarda).
//   · Perfiles de cargo compartidos en Supabase (antes solo en el navegador).
// ═══════════════════════════════════════════════════════════════

const FE_SMMLV = 1750905;   // salario mínimo 2026
const feE = s => (typeof escH === 'function' ? escH(s) : String(s ?? ''));
const feRRHH = () => ['superadmin', 'analista_rrhh', 'lider_rrhh', 'gerencia'].includes(SC.user?.role);
const feVeFicha = () => ['superadmin', 'analista_rrhh', 'lider_rrhh', 'gerencia', 'juridico'].includes(SC.user?.role);

const FE_CAMPOS = [
  { g: 'Personal',         k: 'name',            t: 'Nombre' },
  { g: 'Personal',         k: 'cedula',          t: 'Cédula' },
  { g: 'Personal',         k: 'email',           t: 'Correo' },
  { g: 'Personal',         k: 'phone',           t: 'Celular' },
  { g: 'Personal',         k: 'dir',             t: 'Dirección' },
  { g: 'Personal',         k: 'fechaNacimiento', t: 'Fecha de nacimiento' },
  { g: 'Personal',         k: 'fotoData',        t: 'Foto' },
  { g: 'Laboral',          k: 'cargo',           t: 'Cargo' },
  { g: 'Laboral',          k: 'areaId',          t: 'Área' },
  { g: 'Laboral',          k: 'empresaId',       t: 'Empresa' },
  { g: 'Laboral',          k: 'fechaIngreso',    t: 'Fecha de ingreso' },
  { g: 'Laboral',          k: 'salario',         t: 'Salario' },
  { g: 'Laboral',          k: 'jefeInmediato',   t: 'Jefe inmediato' },
  { g: 'Laboral',          k: 'jornada',         t: 'Jornada' },
  { g: 'Laboral',          k: 'horario',         t: 'Horario' },
  { g: 'Seguridad social', k: 'eps',             t: 'EPS' },
  { g: 'Seguridad social', k: 'afp',             t: 'Pensión (AFP)' },
  { g: 'Seguridad social', k: 'arl',             t: 'ARL' },
  { g: 'Seguridad social', k: 'cajaCom',         t: 'Caja de compensación' },
  { g: 'Seguridad social', k: 'fondoCes',        t: 'Fondo de cesantías' },
  { g: 'Bancario',         k: 'banco',           t: 'Banco' },
  { g: 'Bancario',         k: 'numeroCuenta',    t: 'Número de cuenta' },
  { g: 'Emergencia',       k: 'contactoEmergenciaNombre', t: 'Contacto de emergencia' },
  { g: 'Emergencia',       k: 'contactoEmergenciaTel',    t: 'Teléfono de emergencia' },
];
const feVacio = v => v === null || v === undefined || String(v).trim() === '' || v === 0 || v === '0';

function fichaCompletitud(emp) {
  const faltan = FE_CAMPOS.filter(c => feVacio(c.k === 'fotoData' ? (emp.fotoData || emp.fotoVersion) : emp[c.k]));
  const alertas = [];
  const email = String(emp.email || '').trim();
  if (email && !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email)) alertas.push('El correo no tiene un formato válido');
  else if (/@(gamil|gmial|hotmial|outloock)\./i.test(email)) alertas.push('El correo parece mal escrito (' + email.split('@')[1] + ')');
  const tel = String(emp.phone || '').replace(/\D/g, '');
  if (tel && !/^3\d{9}$/.test(tel)) alertas.push('El celular debe tener 10 dígitos y empezar por 3');
  const ced = String(emp.cedula || '').trim();
  if (ced && (!/^\d+$/.test(ced) || ced.length < 5 || ced.length > 11)) alertas.push('La cédula tiene caracteres o una longitud extraña');
  if (emp.salario && emp.status !== 'retirado' && (emp.tipoVinculacion || 'directo') === 'directo' && emp.salario < FE_SMMLV)
    alertas.push('El salario está por debajo del mínimo (' + FE_SMMLV.toLocaleString('es-CO') + ')');
  const fi = String(emp.fechaIngreso || '');
  if (fi && !/^\d{4}-\d{2}-\d{2}$/.test(fi)) alertas.push('La fecha de ingreso no es válida (' + fi + ')');
  else if (fi && fi > new Date().toISOString().slice(0, 10)) alertas.push('La fecha de ingreso está en el futuro');
  if (emp.status === 'retirado' && !emp.fechaRetiro) alertas.push('Está retirado pero no tiene fecha de retiro');
  if (emp.fechaRetiro && fi && emp.fechaRetiro < fi) alertas.push('La fecha de retiro es anterior al ingreso');
  if (emp.fechaNacimiento && /^\d{4}-\d{2}-\d{2}$/.test(emp.fechaNacimiento)) {
    const edad = (Date.now() - new Date(emp.fechaNacimiento + 'T12:00:00')) / 31557600000;
    if (edad < 16 || edad > 85) alertas.push('Revisa la fecha de nacimiento (edad ' + Math.floor(edad) + ' años)');
  }
  if (emp.banco && !emp.numeroCuenta) alertas.push('Tiene banco pero no número de cuenta');
  const pct = Math.round((FE_CAMPOS.length - faltan.length) * 100 / FE_CAMPOS.length);
  return { pct, faltan, alertas };
}
function fichaIncompleta(e) { const c = fichaCompletitud(e); return c.pct < 100 || c.alertas.length > 0; }

// Barra para la tarjeta de la lista de empleados
function fichaChipLista(e) {
  if (!feVeFicha()) return '';
  const c = fichaCompletitud(e);
  const col = c.pct === 100 && !c.alertas.length ? 'var(--green)' : c.pct >= 75 ? 'var(--amber)' : 'var(--red)';
  return `<div class="mb-2"><div class="flex justify-between text-xs text-muted mb-1"><span>Ficha de datos${c.alertas.length ? ` · <span style="color:var(--red)">⚠️ ${c.alertas.length}</span>` : ''}</span><span>${c.pct}%</span></div>
    <div class="cp-bar"><div class="cp-fill" style="width:${c.pct}%;background:${col}"></div></div></div>`;
}

// Tarjetas en la pestaña Información de la ficha
function fichaRenderCompletitud(emp) {
  const box = document.getElementById('emp-completitud');
  if (!box) return;
  if (!feVeFicha()) { box.innerHTML = ''; return; }
  const c = fichaCompletitud(emp);
  const ok = c.pct === 100 && !c.alertas.length;
  const col = ok ? '#16a34a' : c.pct >= 75 ? '#f59e0b' : '#dc2626';
  const grupos = [...new Set(c.faltan.map(f => f.g))];
  const id = feE(emp.id);
  box.innerHTML = `
    <div class="glass-card p-4 mb-4" style="border-left:4px solid ${col}">
      <div style="display:flex;gap:14px;align-items:center;flex-wrap:wrap">
        <div style="width:58px;height:58px;border-radius:50%;background:conic-gradient(${col} ${c.pct * 3.6}deg,#e5e7eb 0);display:flex;align-items:center;justify-content:center;flex-shrink:0">
          <div style="width:46px;height:46px;border-radius:50%;background:#fff;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:13px;color:${col}">${c.pct}%</div></div>
        <div style="flex:1;min-width:220px">
          <div style="font-weight:700;color:var(--navy)">${ok ? '✅ Ficha completa y validada' : 'Ficha incompleta o con datos por revisar'}</div>
          <div class="text-xs text-muted">${c.faltan.length ? c.faltan.length + ' dato(s) por diligenciar' : 'Todos los datos diligenciados'}${c.alertas.length ? ' · ' + c.alertas.length + ' alerta(s)' : ''}</div>
        </div>
        ${feRRHH() ? `<div style="display:flex;gap:6px;flex-wrap:wrap">
          <button class="btn btn-ghost btn-sm" onclick="fichaEditarPersonales('${id}')">👨‍👩‍👧 Datos personales</button>
          <button class="btn btn-ghost btn-sm" onclick="fichaSubirFotoRRHH('${id}')">📷 Foto</button>
          <button class="btn btn-primary btn-sm" onclick="openEditEmpModal('${id}')">✏️ Completar ficha</button></div>` : ''}
      </div>
      ${c.faltan.length ? `<div style="margin-top:10px;display:flex;flex-direction:column;gap:4px">${grupos.map(g => `<div class="text-xs"><b style="color:#64748b">${g}:</b>
        ${c.faltan.filter(f => f.g === g).map(f => `<span class="vz-chip c-amber" style="margin:1px">${feE(f.t)}</span>`).join('')}</div>`).join('')}</div>` : ''}
      ${c.alertas.length ? `<div style="margin-top:8px">${c.alertas.map(a => `<div class="text-xs" style="color:#b91c1c">⚠️ ${feE(a)}</div>`).join('')}</div>` : ''}
    </div>
    <div class="glass-card p-5 mb-4">
      <div style="font-weight:700;font-size:14px;color:var(--navy);margin-bottom:10px">👨‍👩‍👧 Datos personales y de emergencia</div>
      <div class="two-col" style="gap:18px">
        <div>
          ${feFila('Fecha de nacimiento', emp.fechaNacimiento ? emp.fechaNacimiento + feEdad(emp.fechaNacimiento) : '')}
          ${feFila('Estado civil', emp.estadoCivil)}
          ${feFila('Hijos', emp.numHijos)}
          ${feFila('Personas a cargo', emp.personasACargo)}
        </div>
        <div>
          ${feFila('Jefe inmediato', emp.jefeInmediato ? emp.jefeInmediato + feCargoDe(emp.jefeInmediato) : (/^ceo$/i.test((emp.cargo||'').trim()) ? 'No aplica (CEO)' : ''))}
          ${feFila('Jornada', [emp.jornada, feHorarioTxt(emp.horario)].filter(Boolean).join(' · '))}
          ${feFila('Días que cuentan en vacaciones', typeof diasLaboralesVac === 'function' ? feDiasTxt(diasLaboralesVac(emp.id)) : '')}
          ${feFila('Contacto de emergencia', [emp.contactoEmergenciaNombre, emp.contactoEmergenciaParentesco ? '(' + emp.contactoEmergenciaParentesco + ')' : ''].filter(Boolean).join(' '))}
          ${feFila('Teléfono de emergencia', emp.contactoEmergenciaTel)}
        </div>
      </div>
    </div>
    <div id="fe-nomina"></div>`;
  fichaRevisarCuenta(emp);
  fichaRenderNomina(emp);
}
// ¿Tiene cuenta de acceso? Los colaboradores cargados directo en la base no la tienen.
async function fichaRevisarCuenta(emp) {
  if (!feRRHH() || emp.status === 'retirado') return;
  const r = await sbFetch('perfiles', 'GET', null, `?emp_id=eq.${encodeURIComponent(emp.id)}&select=user_id&limit=1`);
  if (!Array.isArray(r) || r.length) return;
  if (SC.currentEmpId !== emp.id) return;
  const box = document.getElementById('emp-completitud');
  if (box && !document.getElementById('fe-sin-cuenta')) {
    box.insertAdjacentHTML('afterbegin', `<div id="fe-sin-cuenta" class="glass-card p-4 mb-4" style="border-left:4px solid #dc2626;display:flex;gap:12px;align-items:center;flex-wrap:wrap">
      <div style="flex:1;min-width:220px"><div style="font-weight:700;color:#b91c1c">🔒 Sin cuenta de acceso</div>
        <div class="text-xs text-muted">No puede entrar a la intranet ni ser asignado como líder hasta que se le cree la cuenta.</div></div>
      <button class="btn btn-primary btn-sm" onclick="openRestablecerModal('${feE(emp.id)}')">🔑 Crear cuenta de acceso</button></div>`);
  }
  // El botón del encabezado también lo dice claro
  document.querySelectorAll(`button[onclick="openRestablecerModal('${emp.id}')"]`).forEach(btn => {
    if (btn.textContent.includes('Restablecer')) btn.textContent = '🔑 Crear cuenta de acceso';
  });
}
const FE_JORNADAS = ['Lunes a viernes', 'Lunes a sábado', 'Por turnos'];
const FE_HORARIOS = [['08:00 a 17:00', '8:00 a. m. a 5:00 p. m.'], ['08:00 a 18:00', '8:00 a. m. a 6:00 p. m.'],
                     ['09:00 a 17:00', '9:00 a. m. a 5:00 p. m.'], ['09:00 a 18:00', '9:00 a. m. a 6:00 p. m.'],
                     ['Asignado por el jefe', 'Asignado por el jefe']];
const feHorarioTxt = h => (FE_HORARIOS.find(x => x[0] === h) || [h, h])[1] || '';
const FE_DIAS_N = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const feDiasTxt = r => r && r.dias ? (r.dias.includes(6) ? 'Lunes a sábado' : 'Lunes a viernes') + ' (' + r.fuente + ')' : '';
const feCargoDe = nombre => { const j = SC.empleados.find(e => e.name === nombre); return j?.cargo ? ' · ' + j.cargo : ''; };
const feFila = (t, v) => `<div style="display:flex;justify-content:space-between;gap:10px;padding:5px 0;border-bottom:1px solid #eef1f7;font-size:13px">
  <span class="text-muted">${t}</span><span style="text-align:right">${v === null || v === undefined || String(v).trim() === '' ? '<span class="text-muted">—</span>' : feE(v)}</span></div>`;
const feEdad = f => { const a = Math.floor((Date.now() - new Date(f + 'T12:00:00')) / 31557600000); return isFinite(a) && a > 0 ? ` (${a} años)` : ''; };

// ─── Modal genérico ──────────────────────────────────────────
function feModal(id, titulo, html, obligatorio = false) {
  let m = document.getElementById(id);
  if (!m) {
    m = document.createElement('div'); m.className = 'modal-overlay'; m.id = id;
    if (obligatorio) m.dataset.obligatorio = '1';
    m.innerHTML = `<div class="modal" style="width:96vw;max-width:560px"><div class="modal-header"><div class="modal-title"></div>
      ${obligatorio ? '' : `<button class="modal-close" onclick="closeModal('${id}')">✕</button>`}</div><div class="modal-body"></div></div>`;
    document.body.appendChild(m);
  }
  m.querySelector('.modal-title').textContent = titulo;
  m.querySelector('.modal-body').innerHTML = html;
  openModal(id);
}

// ─── Editar datos personales (RRHH) ──────────────────────────
function fichaEditarPersonales(empId) {
  const emp = SC.empleados.find(e => e.id === empId); if (!emp || !feRRHH()) return;
  const inp = (id, label, v, type = 'text', ph = '') => `<div class="form-group"><label class="form-label">${label}</label>
    <input class="form-input" id="${id}" type="${type}" value="${feE(v ?? '')}" placeholder="${feE(ph)}"></div>`;
  const civiles = ['', 'Soltero(a)', 'Casado(a)', 'Unión libre', 'Separado(a)', 'Divorciado(a)', 'Viudo(a)'];
  if (emp.estadoCivil && !civiles.includes(emp.estadoCivil)) civiles.push(emp.estadoCivil);
  feModal('modal-fe-personales', '👨‍👩‍👧 Datos personales · ' + emp.name, `
    <div class="form-row">${inp('fe-nac', 'Fecha de nacimiento', emp.fechaNacimiento, 'date')}
      <div class="form-group"><label class="form-label">Estado civil</label><select class="form-select" id="fe-civil">
        ${civiles.map(o => `<option ${o === (emp.estadoCivil || '') ? 'selected' : ''} value="${feE(o)}">${feE(o) || '—'}</option>`).join('')}</select></div></div>
    <div class="form-row">${inp('fe-hijos', 'Número de hijos', emp.numHijos, 'number')}${inp('fe-acargo', 'Personas a cargo', emp.personasACargo, 'number')}</div>
    <div class="form-group"><label class="form-label">Jefe inmediato</label><div id="fe-jefe-box" class="text-sm text-muted">Consultando…</div></div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Jornada</label><select class="form-select" id="fe-jornada">
        <option value="">—</option>${FE_JORNADAS.map(o => `<option ${o === emp.jornada ? 'selected' : ''}>${o}</option>`).join('')}</select></div>
      <div class="form-group"><label class="form-label">Horario</label><select class="form-select" id="fe-horario">
        <option value="">—</option>${FE_HORARIOS.map(([v, t]) => `<option value="${v}" ${v === emp.horario ? 'selected' : ''}>${t}</option>`).join('')}</select></div></div>
    <div class="text-xs text-muted" style="margin:-6px 0 10px">La jornada define qué días cuentan como hábiles en sus vacaciones (si trabaja de lunes a viernes, el sábado no se descuenta) y actualiza su horario registrado.</div>
    <div style="font-weight:700;color:var(--navy);margin:6px 0">Contacto de emergencia</div>
    ${inp('fe-cen', 'Nombre', emp.contactoEmergenciaNombre)}
    <div class="form-row">${inp('fe-cet', 'Teléfono', emp.contactoEmergenciaTel, 'tel')}${inp('fe-cep', 'Parentesco', emp.contactoEmergenciaParentesco)}</div>
    <div class="flex gap-3 mt-2"><button class="btn btn-ghost" style="flex:1" onclick="closeModal('modal-fe-personales')">Cancelar</button>
      <button class="btn btn-primary" style="flex:1" id="fe-btn" onclick="fichaGuardarPersonales('${feE(empId)}')">💾 Guardar</button></div>`);
  feCargarJefe(emp);
}
// El jefe sale solo del líder del área; si es líder de área, RRHH elige Gerente General o CEO
async function feCargarJefe(emp) {
  const box = document.getElementById('fe-jefe-box'); if (!box) return;
  const r = await sbFetch('rpc/jefe_inmediato_opciones', 'POST', { p_emp: emp.id });
  if (!r || typeof r !== 'object') { box.textContent = emp.jefeInmediato || '—'; return; }
  if (r.es_lider && !r.es_gerencia) {
    const ops = [r.gerente ? [r.gerente, 'Gerente General'] : null, r.ceo ? [r.ceo, 'CEO'] : null].filter(Boolean);
    box.innerHTML = `<select class="form-select" id="fe-jefe">${ops.map(([n, c]) => `<option value="${feE(n)}" ${n === r.jefe ? 'selected' : ''}>${feE(n)} · ${c}</option>`).join('')}</select>
      <div class="text-xs text-muted mt-1">Es líder de área: reporta a Gerencia.</div>`;
  } else {
    box.innerHTML = `<b>${feE(r.jefe || 'No aplica (CEO)')}</b>${r.jefe ? `<span class="text-muted">${feE(feCargoDe(r.jefe))}</span>` : ''}
      <div class="text-xs text-muted mt-1">${r.es_gerencia ? 'Gerencia.' : 'Se asigna automáticamente: es el líder de su área (cambia en «Líderes por área»).'}</div>`;
  }
}
async function fichaGuardarPersonales(empId) {
  const emp = SC.empleados.find(e => e.id === empId); if (!emp) return;
  const v = id => document.getElementById(id)?.value.trim() || null;
  const n = id => { const x = v(id); return x === null ? null : Math.max(0, parseInt(x, 10) || 0); };
  const tel = v('fe-cet');
  if (tel && !/^\d{7,10}$/.test(tel.replace(/\D/g, ''))) { showNotif('El teléfono de emergencia no es válido', 'error'); return; }
  const fila = { fecha_nacimiento: v('fe-nac'), estado_civil: v('fe-civil'), num_hijos: n('fe-hijos'), personas_a_cargo: n('fe-acargo'),
                 jornada: v('fe-jornada'), horario: v('fe-horario'), contacto_emergencia_nombre: v('fe-cen'),
                 contacto_emergencia_tel: tel ? tel.replace(/\D/g, '') : null, contacto_emergencia_parentesco: v('fe-cep') };
  if (document.getElementById('fe-jefe')) fila.jefe_inmediato = v('fe-jefe');   // solo líderes de área: elige CEO o Gerente
  const btn = document.getElementById('fe-btn'); if (btn) btn.disabled = true;
  const r = await sbFetch('empleados', 'PATCH', fila, `?id=eq.${encodeURIComponent(empId)}`, { Prefer: 'return=representation' });
  if (btn) btn.disabled = false;
  if (r === null) return;
  // La base recalcula el jefe inmediato: se toma lo que quedó guardado
  Object.assign(emp, feDesdeFila(Array.isArray(r) && r[0] ? r[0] : fila));
  if (fila.jornada) await feSincronizarHorario(emp);
  closeModal('modal-fe-personales'); showNotif('✅ Datos personales guardados');
  fichaRenderCompletitud(emp);
}
// Mapea las columnas nuevas de la base al objeto del empleado (lo usa dbToEmp)
function feDesdeFila(r) {
  return {
    fechaNacimiento: r.fecha_nacimiento || '', estadoCivil: r.estado_civil || '',
    numHijos: r.num_hijos ?? null, personasACargo: r.personas_a_cargo ?? null,
    jefeInmediato: r.jefe_inmediato || '', jornada: r.jornada || '', horario: r.horario || '',
    contactoEmergenciaNombre: r.contacto_emergencia_nombre || '', contactoEmergenciaTel: r.contacto_emergencia_tel || '',
    contactoEmergenciaParentesco: r.contacto_emergencia_parentesco || '',
    ...('correo_corporativo' in r ? { correoCorporativo: r.correo_corporativo || '' } : {}),
  };
}

// La jornada de la ficha también queda como horario registrado (lo usan vacaciones y asistencia)
async function feSincronizarHorario(emp) {
  const dias = emp.jornada === 'Lunes a viernes' ? ['L', 'M', 'X', 'J', 'V'] : ['L', 'M', 'X', 'J', 'V', 'S'];
  const [ent, sal] = /^\d{2}:\d{2} a \d{2}:\d{2}$/.test(emp.horario || '') ? emp.horario.split(' a ') : ['', ''];
  const tipo = emp.jornada === 'Por turnos' ? 'rotativo' : 'fijo';
  const fila = { emp_id: emp.id, tipo, dias_laborales: JSON.stringify(dias), entrada: ent, salida: sal,
                 modificado_por: SC.user?.name || '', modificado_rol: SC.user?.roleName || SC.user?.role || '', fecha: new Date().toISOString() };
  const r = await sbFetch('horarios', 'POST', fila, '?on_conflict=emp_id', { Prefer: 'resolution=merge-duplicates,return=minimal' });
  if (r === null) return;
  SC.horarios = SC.horarios || {};
  const h = SC.horarios[emp.id] || { dias: {}, descanso: 0, horasSemana: 0, descripcion: '' };
  Object.assign(h, { tipo, diasLaborales: dias, entrada: ent, salida: sal, modificadoPor: fila.modificado_por });
  SC.horarios[emp.id] = h;
}

// ─── Nómina y bonos no salariales (CONFIDENCIAL) ─────────────
// La tabla empleados_nomina solo la leen RRHH, Gerencia, Jurídica y Super Admin
// (lo garantiza la base con RLS); el colaborador y el líder de área no la ven.
const FE_NOM = [
  ['Devengos', [['salario', 'Salario básico'], ['auxilio_transporte', 'Auxilio de transporte'], ['no_salarial_mensual', 'Bono no salarial mensual'],
                ['no_salarial_ocasional', 'Bono no salarial ocasional'], ['devengo', 'Devengo'], ['total', 'Total']]],
  ['Prestaciones (provisión)', [['cesantias', 'Cesantías'], ['int_cesantias', 'Intereses cesantías'], ['prima', 'Prima'], ['vacaciones', 'Vacaciones'], ['prestaciones', 'Total prestaciones']]],
  ['Seguridad social y parafiscales', [['pension_patronal', 'Pensión (empresa)'], ['salud_patronal', 'Salud (empresa)'], ['arl', 'ARL'], ['caja', 'Caja de compensación'],
                ['sena', 'SENA'], ['icbf', 'ICBF'], ['seguridad_social', 'Total seguridad social']]],
];
const fePeso = n => (n === null || n === undefined || n === '') ? '—' : '$ ' + Math.round(Number(n)).toLocaleString('es-CO');
async function fichaRenderNomina(emp) {
  const box = document.getElementById('fe-nomina'); if (!box || !feVeFicha()) return;
  const r = await sbFetch('empleados_nomina', 'GET', null, `?emp_id=eq.${encodeURIComponent(emp.id)}&select=*`);
  if (!Array.isArray(r) || SC.currentEmpId !== emp.id) return;
  const n = r[0];
  const bonos = n ? (Number(n.no_salarial_mensual) || 0) + (Number(n.no_salarial_ocasional) || 0) : 0;
  box.innerHTML = `<div class="glass-card p-5 mb-4" style="border-left:4px solid #7c3aed">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px">
      <div><div style="font-weight:700;font-size:14px;color:var(--navy)">💰 Nómina y bonos no salariales</div>
        <div class="text-xs" style="color:#7c3aed">🔒 Confidencial · no lo ve el colaborador ni su líder de área</div></div>
      ${feRRHH() ? `<button class="btn btn-ghost btn-sm" onclick="fichaEditarBonos('${feE(emp.id)}')">✏️ Bonos no salariales</button>` : ''}
    </div>
    ${!n ? '<div class="text-sm text-muted">Sin valores de nómina registrados.</div>' : `
      <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:12px">
        <div class="stat-card" style="padding:10px 14px;flex:1;min-width:150px"><div class="stat-label">Bonos no salariales / mes</div><div class="stat-value" style="font-size:18px;color:#7c3aed">${fePeso(bonos)}</div>
          ${n.bono_concepto ? `<div class="text-xs text-muted">${feE(n.bono_concepto)}</div>` : ''}</div>
        <div class="stat-card" style="padding:10px 14px;flex:1;min-width:150px"><div class="stat-label">Costo mensual empresa</div><div class="stat-value" style="font-size:18px">${fePeso(n.costo_mes)}</div></div>
        <div class="stat-card" style="padding:10px 14px;flex:1;min-width:150px"><div class="stat-label">Riesgo ARL · Dotación</div><div class="stat-value" style="font-size:16px">${feE(n.clase_riesgo || '—')} · ${n.dotacion === true ? 'Sí' : n.dotacion === false ? 'No' : '—'}</div></div>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:14px">
        ${FE_NOM.map(([g, cs]) => `<div><div class="text-xs" style="font-weight:700;color:#64748b;margin-bottom:4px">${g}</div>
          ${cs.map(([k, t]) => feFila(t, fePeso(n[k]))).join('')}</div>`).join('')}
      </div>
      <div class="text-xs text-muted mt-2">Fuente: ${feE(n.fuente || '—')} · actualizado ${feE(String(n.updated_at || '').slice(0, 10))}${n.updated_by ? ' por ' + feE(n.updated_by) : ''}</div>`}
  </div>`;
  box.dataset.nomina = JSON.stringify(n || {});
}
function fichaEditarBonos(empId) {
  if (!feRRHH()) return;
  const emp = SC.empleados.find(e => e.id === empId);
  let n = {}; try { n = JSON.parse(document.getElementById('fe-nomina')?.dataset.nomina || '{}'); } catch (e) {}
  feModal('modal-fe-bonos', '💰 Bonos no salariales · ' + (emp?.name || ''), `
    <div class="info-box" style="font-size:12px;margin-bottom:10px">🔒 Confidencial: el colaborador no ve estos valores.</div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Bono no salarial mensual ($)</label><input class="form-input" id="fe-bm" type="number" min="0" step="1000" value="${n.no_salarial_mensual ?? ''}"></div>
      <div class="form-group"><label class="form-label">Bono no salarial ocasional ($)</label><input class="form-input" id="fe-bo" type="number" min="0" step="1000" value="${n.no_salarial_ocasional ?? ''}"></div></div>
    <div class="form-group"><label class="form-label">Concepto</label><input class="form-input" id="fe-bc" value="${feE(n.bono_concepto || '')}" placeholder="Ej.: bono de rodamiento, alimentación, cumplimiento…"></div>
    <div class="flex gap-3 mt-2"><button class="btn btn-ghost" style="flex:1" onclick="closeModal('modal-fe-bonos')">Cancelar</button>
      <button class="btn btn-primary" style="flex:1" id="fe-bbtn" onclick="fichaGuardarBonos('${feE(empId)}')">💾 Guardar</button></div>`);
}
async function fichaGuardarBonos(empId) {
  const num = id => { const x = document.getElementById(id)?.value; return x === '' || x == null ? null : Math.max(0, Number(x) || 0); };
  const fila = { emp_id: empId, no_salarial_mensual: num('fe-bm'), no_salarial_ocasional: num('fe-bo'),
                 bono_concepto: document.getElementById('fe-bc')?.value.trim() || null, updated_by: SC.user?.name || '', updated_at: new Date().toISOString() };
  const btn = document.getElementById('fe-bbtn'); if (btn) btn.disabled = true;
  const r = await sbFetch('empleados_nomina', 'POST', fila, '?on_conflict=emp_id', { Prefer: 'resolution=merge-duplicates,return=minimal' });
  if (btn) btn.disabled = false;
  if (r === null) return;
  closeModal('modal-fe-bonos'); showNotif('✅ Bonos guardados');
  const emp = SC.empleados.find(e => e.id === empId); if (emp) fichaRenderNomina(emp);
}

// ─── Foto: se reduce y se guarda en la base ──────────────────
function feReducirImagen(file, lado = 360) {
  return new Promise((ok, mal) => {
    const fr = new FileReader();
    fr.onerror = () => mal(new Error('No se pudo leer la imagen'));
    fr.onload = () => {
      const img = new Image();
      img.onerror = () => mal(new Error('El archivo no es una imagen válida'));
      img.onload = () => {
        const s = Math.min(1, lado / Math.max(img.width, img.height));
        const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        ok(c.toDataURL('image/jpeg', 0.82));
      };
      img.src = fr.result;
    };
    fr.readAsDataURL(file);
  });
}
async function fichaGuardarFoto(file, empId = SC.user?.empId) {
  if (!file || !empId) return false;
  if (!String(file.type).startsWith('image/')) { showNotif('Solo se aceptan imágenes (JPG, PNG…)', 'error'); return false; }
  if (file.size > 15 * 1024 * 1024) { showNotif('La imagen es muy pesada (máx. 15 MB)', 'error'); return false; }
  let data;
  try { data = await feReducirImagen(file); } catch (e) { showNotif(e.message, 'error'); return false; }
  const r = await sbFetch('empleados', 'PATCH', { foto_data: data }, `?id=eq.${encodeURIComponent(empId)}&select=foto_version`, { 'Prefer': 'return=representation' });
  if (r === null) return false;
  const emp = SC.empleados.find(x => x.id === empId);
  const version = (Array.isArray(r) && r[0]?.foto_version) || new Date().toISOString();
  if (emp) { emp.fotoData = data; emp.fotoVersion = version; }
  if (typeof fotosActualizarCache === 'function') fotosActualizarCache(empId, data, version);
  return true;
}
// RRHH sube la foto de un colaborador desde su ficha
function fichaSubirFotoRRHH(empId) {
  const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*';
  i.onchange = async () => {
    if (await fichaGuardarFoto(i.files?.[0], empId)) {
      showNotif('📷 Foto guardada');
      if (typeof openEmpleadoDetail === 'function') openEmpleadoDetail(empId);
    }
  };
  i.click();
}

// ─── Foto obligatoria al iniciar sesión ──────────────────────
function fichaRevisarFoto() {
  const empId = SC.user?.empId; if (!empId) return false;
  const emp = SC.empleados.find(e => e.id === empId);
  if (!emp || emp.status === 'retirado' || emp.fotoData || emp.fotoVersion) return false;
  if (document.getElementById('modal-fe-foto')?.classList.contains('open')) return true;
  feModal('modal-fe-foto', '📷 Sube tu foto de perfil', `
    <div class="info-box" style="font-size:13px;margin-bottom:12px">Para continuar, sube una foto tuya reciente, de frente y con buena luz.
      Se usa en tu ficha y en los documentos de la empresa.</div>
    <div style="display:flex;justify-content:center;margin-bottom:12px"><div id="fe-foto-prev" style="width:140px;height:140px;border-radius:50%;background:#f1f5f9;display:flex;align-items:center;justify-content:center;font-size:44px;overflow:hidden">📷</div></div>
    <input type="file" id="fe-foto-file" accept="image/*" capture="user" class="form-input" onchange="fichaPrevisualizar(this)">
    <div class="text-xs text-muted mt-1 mb-3">En el celular puedes tomarla con la cámara.</div>
    <button class="btn btn-primary full-w" id="fe-foto-btn" onclick="fichaConfirmarFoto()" disabled>💾 Guardar foto y continuar</button>`, true);
  return true;
}
async function fichaPrevisualizar(input) {
  const f = input.files?.[0]; const btn = document.getElementById('fe-foto-btn');
  if (!f) { if (btn) btn.disabled = true; return; }
  try {
    const d = await feReducirImagen(f);
    document.getElementById('fe-foto-prev').innerHTML = `<img src="${d}" style="width:100%;height:100%;object-fit:cover">`;
    if (btn) btn.disabled = false;
  } catch (e) { showNotif(e.message, 'error'); if (btn) btn.disabled = true; }
}
async function fichaConfirmarFoto() {
  const f = document.getElementById('fe-foto-file')?.files?.[0]; if (!f) return;
  const btn = document.getElementById('fe-foto-btn'); if (btn) { btn.disabled = true; btn.textContent = '⏳ Guardando…'; }
  const ok = await fichaGuardarFoto(f);
  if (btn) { btn.disabled = false; btn.textContent = '💾 Guardar foto y continuar'; }
  if (!ok) return;
  closeModal('modal-fe-foto'); showNotif('📷 Foto guardada. ¡Gracias!');
  if (SC.currentView === 'mi-portal' && typeof showView === 'function') showView('mi-portal');
}

// ─── Perfiles de cargo en la base ────────────────────────────
async function cargarPerfilesCargoDB() {
  const filas = await sbFetch('perfiles_cargo', 'GET', null, '?select=cargo,datos');
  if (!Array.isArray(filas)) return;   // tabla aún no creada: se sigue con lo del navegador
  const locales = SC.perfilesCargo || {};
  const db = {}; filas.forEach(f => { db[f.cargo] = f.datos; });
  // Perfiles que solo existían en este navegador: subirlos a la base (RRHH)
  // (también los que RRHH armó a mano y en la base solo está el perfil básico automático)
  const soloLocales = Object.keys(locales).filter(k => !db[k] || (db[k]?.basico && !locales[k]?.basico));
  if (soloLocales.length && feRRHH()) {
    const r = await sbFetch('perfiles_cargo', 'POST', soloLocales.map(k => ({ cargo: k, datos: locales[k], updated_by: SC.user?.name || '' })),
      '?on_conflict=cargo', { Prefer: 'resolution=merge-duplicates,return=minimal' });
    if (r !== null) soloLocales.forEach(k => { db[k] = locales[k]; });
  }
  SC.perfilesCargo = { ...locales, ...db };
  try { localStorage.setItem('sc_perfiles_cargo', JSON.stringify(SC.perfilesCargo)); } catch (e) {}
}
async function guardarPerfilCargoDB(cargo) {
  if (!cargo || !SC.perfilesCargo?.[cargo]) return true;
  delete SC.perfilesCargo[cargo].basico;   // ya lo revisó RRHH: deja de ser el perfil automático
  const r = await sbFetch('perfiles_cargo', 'POST',
    { cargo, datos: SC.perfilesCargo[cargo], updated_by: SC.user?.name || '', updated_at: new Date().toISOString() },
    '?on_conflict=cargo', { Prefer: 'resolution=merge-duplicates,return=minimal' });
  return r !== null;
}

Object.assign(window, { fichaRenderNomina, fichaEditarBonos, fichaGuardarBonos, fichaRevisarCuenta, fichaCompletitud, fichaIncompleta, fichaChipLista, fichaRenderCompletitud, fichaEditarPersonales,
  fichaGuardarPersonales, feDesdeFila, fichaGuardarFoto, fichaSubirFotoRRHH, fichaRevisarFoto, fichaPrevisualizar,
  fichaConfirmarFoto, cargarPerfilesCargoDB, guardarPerfilCargoDB });
