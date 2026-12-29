// ═══════════════════════════════════════════════════════════════
// SPECIAL RRHH — Exportar a Excel para nómina
//
// Un solo libro .xlsx con lo que cruza nómina en un período:
//   · Resumen por colaborador (días y horas que afectan la nómina)
//   · Permisos, Incapacidades, Vacaciones
//   · Novedades del día (planeador de las áreas)
//   · Novedades de nómina (devengados y deducciones)
//   · Préstamos y descuentos activos
//   · Malla de turnos (horas por tipo)
// Cada registro trae los días que caen DENTRO del período, además
// del total de la solicitud, para que el cruce sea directo.
//
// No se exporta el diagnóstico de las incapacidades: es un dato de
// salud reservado y nómina no lo necesita.
// ═══════════════════════════════════════════════════════════════

function enPuedeExportar() {
  return (typeof esRRHHoAdmin === 'function' && esRRHHoAdmin())
      || (typeof puedeSubirNominaMensual === 'function' && puedeSubirNominaMensual());
}
window.enPuedeExportar = enPuedeExportar;

// Botón para las barras de acciones de las vistas
function enBotonExportar() {
  return enPuedeExportar()
    ? `<button class="btn btn-ghost btn-sm" onclick="abrirExportNomina()" title="Permisos, incapacidades, vacaciones y novedades del período">📊 Excel para nómina</button>`
    : '';
}
window.enBotonExportar = enBotonExportar;

// ─── Fechas ─────────────────────────────────────────────────────
const enISO = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const enFecha = s => { const t = String(s || '').slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(t) ? new Date(t + 'T00:00:00') : null; };
function enSumarDias(iso, n) { const d = enFecha(iso); if (!d) return ''; d.setDate(d.getDate() + n); return enISO(d); }
// Días calendario de [a, b] que caen en [desde, hasta]
function enCruce(a, b, desde, hasta) {
  if (!a) return { ini: '', fin: '', dias: 0 };
  const ini = a > desde ? a : desde, fin = (b || a) < hasta ? (b || a) : hasta;
  if (ini > fin) return { ini: '', fin: '', dias: 0 };
  return { ini, fin, dias: Math.round((enFecha(fin) - enFecha(ini)) / 86400000) + 1 };
}
// Períodos rápidos: mes y quincenas de los últimos 6 meses
function enPeriodos() {
  const hoy = new Date(), out = [];
  for (let k = 0; k < 6; k++) {
    const d = new Date(hoy.getFullYear(), hoy.getMonth() - k, 1);
    const y = d.getFullYear(), m = d.getMonth();
    const ult = new Date(y, m + 1, 0).getDate();
    const mes = d.toLocaleDateString('es-CO', { month: 'long', year: 'numeric' });
    const p = (dd) => enISO(new Date(y, m, dd));
    out.push({ k: `${y}-${m}-M`,  t: `${mes} · mes completo`, desde: p(1),  hasta: p(ult) });
    out.push({ k: `${y}-${m}-Q1`, t: `${mes} · 1.ª quincena (1–15)`, desde: p(1), hasta: p(15) });
    out.push({ k: `${y}-${m}-Q2`, t: `${mes} · 2.ª quincena (16–${ult})`, desde: p(16), hasta: p(ult) });
  }
  return out;
}

// ─── Modal ──────────────────────────────────────────────────────
function abrirExportNomina() {
  if (!enPuedeExportar()) { showNotif('No tienes permiso para exportar la información de nómina', 'error'); return; }
  let m = document.getElementById('modal-export-nomina');
  if (!m) {
    m = document.createElement('div');
    m.id = 'modal-export-nomina';
    m.className = 'modal-overlay';
    m.innerHTML = `<div class="modal" style="max-width:560px">
      <div class="modal-header"><div class="modal-title">📊 Excel para <span>nómina</span></div>
        <button class="modal-close" onclick="closeModal('modal-export-nomina')">✕</button></div>
      <div class="modal-body">
        <p class="text-sm text-muted mb-3">Descarga en un solo libro los permisos, incapacidades, vacaciones y novedades del período, con un resumen por colaborador para cruzar con la nómina.</p>
        <div class="form-group"><label class="form-label">Período</label>
          <select class="form-select" id="en-periodo" onchange="enAplicarPeriodo()"></select></div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
          <div class="form-group"><label class="form-label">Desde</label><input type="date" class="form-input" id="en-desde"></div>
          <div class="form-group"><label class="form-label">Hasta</label><input type="date" class="form-input" id="en-hasta"></div>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
          <div class="form-group"><label class="form-label">Empresa</label>
            <select class="form-select" id="en-empresa"><option value="">Todas</option>
              ${(SC.empresas || []).map(e => `<option value="${escH(e.id)}">${escH(e.name)}</option>`).join('')}</select></div>
          <div class="form-group"><label class="form-label">Estado de las solicitudes</label>
            <select class="form-select" id="en-estado">
              <option value="aprobadas">Solo aprobadas</option>
              <option value="todas">Todas (incluye pendientes y rechazadas)</option></select></div>
        </div>
        <label class="text-sm" style="display:flex;gap:8px;align-items:center">
          <input type="checkbox" id="en-retirados"> Incluir colaboradores ya retirados antes del período</label>
      </div>
      <div class="modal-footer">
        <button class="btn btn-ghost" onclick="closeModal('modal-export-nomina')">Cancelar</button>
        <button class="btn btn-primary" onclick="descargarExcelNomina()">⬇️ Descargar Excel</button>
      </div></div>`;
    document.body.appendChild(m);
  }
  const sel = document.getElementById('en-periodo');
  sel.innerHTML = enPeriodos().map(p => `<option value="${p.k}" data-d="${p.desde}" data-h="${p.hasta}">${escH(p.t)}</option>`).join('')
    + '<option value="otro">Otro rango…</option>';
  enAplicarPeriodo();
  // Si la vista está filtrada por un período, el Excel arranca con ese período
  const rf = typeof ffRangoActual === 'function' ? ffRangoActual() : null;
  if (rf) {
    const igual = [...sel.options].find(o => o.dataset.d === rf.desde && o.dataset.h === rf.hasta);
    sel.value = igual ? igual.value : 'otro';
    document.getElementById('en-desde').value = rf.desde;
    document.getElementById('en-hasta').value = rf.hasta;
  }
  openModal('modal-export-nomina');
}
function enAplicarPeriodo() {
  const o = document.getElementById('en-periodo')?.selectedOptions[0];
  if (!o || o.value === 'otro') return;
  document.getElementById('en-desde').value = o.dataset.d;
  document.getElementById('en-hasta').value = o.dataset.h;
}
window.abrirExportNomina = abrirExportNomina;
window.enAplicarPeriodo = enAplicarPeriodo;

// ─── Construcción del libro ─────────────────────────────────────
// Devuelve { hojas: {nombre: [filas]}, desde, hasta } — separado de la
// descarga para poder probarlo.
function enConstruir(opc) {
  const { desde, hasta, empresa = '', soloAprobadas = true, retirados = false } = opc;
  const emps = (SC.empleados || []).filter(e =>
    (!empresa || e.empresaId === empresa) &&
    (typeof empVisibleParaUsuario !== 'function' || empVisibleParaUsuario(e.id)) &&
    ((e.status || 'activo') !== 'retirado' || retirados || (e.fechaRetiro && e.fechaRetiro >= desde)));
  const porId = new Map(emps.map(e => [e.id, e]));
  const area = id => (SC.areas || []).find(a => String(a.id) === String(id))?.name || '';
  const emp_ = id => (SC.empresas || []).find(x => x.id === id)?.name || id || '';
  const base = e => ({ 'Cédula': e.cedula || '', 'Colaborador': e.name || '', 'Empresa': emp_(e.empresaId), 'Área': area(e.areaId), 'Cargo': e.cargo || '' });
  const aprob = s => !soloAprobadas || ['aprobado', 'aprobada', 'disfrutado', 'validada', 'radicada'].includes(String(s || '').toLowerCase());
  const habiles = (a, b, empId) => (typeof calcDiasHabilesVac === 'function' && a && b) ? calcDiasHabilesVac(a, b, empId) : '';
  const num = v => { const n = parseFloat(v); return isNaN(n) ? 0 : n; };

  // Acumulado por colaborador para el resumen
  const R = new Map();
  const acc = (id) => { if (!R.has(id)) R.set(id, { permDias: 0, permHoras: 0, permDesc: 0, licRem: 0, licNoRem: 0, incDias: 0, vacHab: 0, vacCal: 0, ausencias: 0, tardanzas: 0, hExtra: 0, dominical: 0, nocturno: 0, devengado: 0, deduccion: 0, cuotas: 0 }); return R.get(id); };

  // Permisos
  const permisos = [];
  (SC.permisos || []).forEach(p => {
    const e = porId.get(p.empId); if (!e || !aprob(p.status)) return;
    const fin = p.fin || p.inicio;
    const c = enCruce(p.inicio, fin, desde, hasta); if (!c.dias) return;
    const r = acc(e.id);
    const horas = p.esPorHoras ? num(p.dias) : 0;
    const diasPer = p.esPorHoras ? 0 : c.dias;
    const tipo = String(p.tipo || '');
    const descontable = p.descontable === 'si' || p.descontable === true;
    if (p.esPorHoras) r.permHoras += horas; else r.permDias += diasPer;
    if (tipo === 'licencia_no_remunerada' || descontable) r.permDesc += diasPer;
    if (tipo === 'licencia_no_remunerada') r.licNoRem += diasPer;
    else if (/^licencia/.test(tipo)) r.licRem += diasPer;
    permisos.push({ ...base(e),
      'Tipo': typeof tipoPermisoLabel === 'function' ? tipoPermisoLabel(tipo) : tipo,
      'Desde': p.inicio, 'Hasta': fin,
      'Por horas': p.esPorHoras ? 'Sí' : 'No',
      'Hora inicio': p.horaInicio || '', 'Hora fin': p.horaFin || '',
      'Total solicitud (días u horas)': num(p.dias),
      'Días en el período': diasPer, 'Horas en el período': horas,
      'Descontable': descontable ? 'Sí' : (p.descontable === 'no' || p.descontable === false) ? 'No' : 'Por definir',
      'Días descontables': p.diasDescontables ?? '', 'Días no descontables': p.diasNoDescontables ?? '',
      'Tratamiento': p.tratamiento || '', 'Estado': p.status || '', 'Motivo': p.motivo || '' });
  });

  // Incapacidades (sin diagnóstico)
  const incap = [];
  (SC.incapacidades || []).forEach(i => {
    const e = porId.get(i.empId); if (!e || !aprob(i.status)) return;
    const dias = num(i.dias);
    const fin = dias > 0 ? enSumarDias(i.fechaInicio, dias - 1) : i.fechaInicio;
    const c = enCruce(i.fechaInicio, fin, desde, hasta); if (!c.dias) return;
    acc(e.id).incDias += c.dias;
    // Días 1 y 2 de la incapacidad (los paga el empleador) que caen en el período
    const offset = Math.round((enFecha(c.ini) - enFecha(i.fechaInicio)) / 86400000);
    const empleador = Math.max(0, Math.min(2, dias) - offset);
    incap.push({ ...base(e), 'EPS': i.eps || e.eps || '', 'Desde': i.fechaInicio, 'Hasta': fin,
      'Total días incapacidad': dias, 'Días en el período': c.dias,
      'Días 1 y 2 en el período (empleador)': Math.min(empleador, c.dias),
      'Epicrisis requerida': i.requiereEpicrisis ? 'Sí' : 'No', 'Estado': i.status || '' });
  });

  // Vacaciones
  const vac = [];
  (SC.vacaciones || []).forEach(v => {
    const e = porId.get(v.empId); if (!e || !aprob(v.estado)) return;
    const c = enCruce(v.inicio, v.fin, desde, hasta); if (!c.dias) return;
    const hab = habiles(c.ini, c.fin, e.id);
    const r = acc(e.id); r.vacCal += c.dias; r.vacHab += num(hab);
    vac.push({ ...base(e), 'Período causado': v.periodo || '', 'Desde': v.inicio, 'Hasta': v.fin,
      'Días hábiles solicitud': num(v.dias), 'Días calendario en el período': c.dias,
      'Días hábiles en el período': hab, 'Horario': e.horario || '', 'Estado': v.estado || '', 'Observación': v.obs || '' });
  });

  // Novedades del día (planeador de las áreas)
  const nov = [];
  const etiq = t => (typeof TIPO_NOVEDAD_LABEL !== 'undefined' && TIPO_NOVEDAD_LABEL[t]) ? TIPO_NOVEDAD_LABEL[t].replace(/^\S+\s/, '') : t;
  (SC.novedadesArea || []).forEach(n => {
    const e = porId.get(n.empId); if (!e || !n.fecha || n.fecha < desde || n.fecha > hasta) return;
    const r = acc(e.id), h = num(n.horas);
    if (n.tipo === 'ausencia') r.ausencias += 1;
    if (n.tipo === 'tardanza') r.tardanzas += 1;
    if (n.tipo === 'hora_extra') r.hExtra += h;
    if (n.tipo === 'dominical') r.dominical += h;
    if (n.tipo === 'nocturno') r.nocturno += h;
    nov.push({ ...base(e), 'Fecha': n.fecha, 'Novedad': etiq(n.tipo), 'Horas': n.horas ?? '', 'Descripción': n.descripcion || '', 'Reportado por': n.reportadoPor || '' });
  });

  // Novedades de nómina (devengados y deducciones) de los meses del rango
  const nn = [];
  const meses = new Set();
  { const d = enFecha(desde), h = enFecha(hasta); while (d && h && d <= h) { meses.add(enISO(d).slice(0, 7)); d.setDate(d.getDate() + 1); } }
  (SC.novedades || []).forEach(n => {
    const e = porId.get(n.empId); if (!e || !meses.has(String(n.periodo || '').slice(0, 7))) return;
    const def = (typeof TIPOS_NOVEDAD !== 'undefined' && TIPOS_NOVEDAD[n.tipo]) || { label: n.tipo, tipo: '' };
    const valor = num(n.valor);
    if (def.tipo === 'devengado') acc(e.id).devengado += valor;
    if (def.tipo === 'deduccion') acc(e.id).deduccion += valor;
    nn.push({ ...base(e), 'Período': n.periodo || '', 'Concepto': def.label || n.tipo,
      'Clase': def.tipo === 'deduccion' ? 'Deducción' : def.tipo === 'devengado' ? 'Devengado' : '',
      'Cantidad': n.cantidad ?? '', 'Valor': valor, 'Descripción': n.descripcion || '', 'Estado': n.estado || '' });
  });

  // Préstamos y descuentos activos
  const desc = [];
  (SC.descuentos || []).forEach(d => {
    const e = porId.get(d.empId); if (!e || (d.estado || 'activo') !== 'activo') return;
    const cuotas = Math.max(1, num(d.cuotas) || 1), pagadas = num(d.cuotasPagadas);
    const cuota = Math.round(num(d.monto) / cuotas);
    acc(e.id).cuotas += cuota;
    desc.push({ ...base(e), 'Tipo': d.tipo || '', 'Monto total': num(d.monto), 'Cuotas': cuotas, 'Cuotas pagadas': pagadas,
      'Valor cuota': cuota, 'Saldo': Math.max(0, num(d.monto) - cuota * pagadas), 'Descripción': d.descripcion || '', 'Fecha': d.fecha || '' });
  });

  // Malla de turnos: horas por tipo dentro del período
  const malla = [];
  const TIPOS_M = { normal: 'Normal', hora_extra: 'Hora extra', dominical: 'Dominical/Festivo', nocturno: 'Nocturno', ausencia: 'Ausencia', permiso: 'Permiso', incapacidad: 'Incapacidad' };
  Object.entries(SC.mallas || {}).forEach(([empId, periodos]) => {
    const e = porId.get(empId); if (!e) return;
    const tot = {}; let hay = false;
    Object.entries(periodos || {}).forEach(([per, m]) => {
      Object.keys(TIPOS_M).forEach(t => (m?.[t] || []).forEach((h, i) => {
        const f = `${per}-${String(i + 1).padStart(2, '0')}`;
        if (f >= desde && f <= hasta && num(h)) { tot[t] = (tot[t] || 0) + num(h); hay = true; }
      }));
    });
    if (hay) malla.push({ ...base(e), ...Object.fromEntries(Object.entries(TIPOS_M).map(([k, l]) => [l + ' (h)', tot[k] || 0])) });
  });

  // Resumen: todos los colaboradores del filtro, tengan o no novedades
  const resumen = emps.map(e => {
    const r = R.get(e.id) || acc(e.id);
    return { ...base(e), 'Estado': e.status || 'activo', 'Ingreso': e.fechaIngreso || '', 'Retiro': e.fechaRetiro || '',
      'Salario': num(e.salario) || '', 'Auxilio transporte': e.subsidioTransporte === false ? 'No' : 'Sí',
      'Días vacaciones (hábiles)': r.vacHab, 'Días vacaciones (calendario)': r.vacCal,
      'Días incapacidad': r.incDias,
      'Días de permiso': r.permDias, 'Horas de permiso': r.permHoras, 'Días de permiso descontables': r.permDesc,
      'Días licencia remunerada': r.licRem, 'Días licencia no remunerada': r.licNoRem,
      'Ausencias reportadas': r.ausencias, 'Tardanzas reportadas': r.tardanzas,
      'Horas extra': r.hExtra, 'Horas dominical/festivo': r.dominical, 'Horas nocturnas': r.nocturno,
      'Otros devengados': r.devengado, 'Otras deducciones': r.deduccion, 'Cuota préstamos': r.cuotas };
  }).sort((a, b) => String(a['Colaborador']).localeCompare(String(b['Colaborador']), 'es'));

  const ord = (arr, k) => arr.sort((a, b) => String(a['Colaborador']).localeCompare(String(b['Colaborador']), 'es') || String(a[k] || '').localeCompare(String(b[k] || '')));
  return { desde, hasta, hojas: {
    'Resumen': resumen,
    'Permisos': ord(permisos, 'Desde'),
    'Incapacidades': ord(incap, 'Desde'),
    'Vacaciones': ord(vac, 'Desde'),
    'Novedades del día': ord(nov, 'Fecha'),
    'Novedades de nómina': ord(nn, 'Período'),
    'Préstamos y descuentos': ord(desc, 'Fecha'),
    'Malla de turnos': ord(malla, 'Cédula'),
  } };
}
window.enConstruir = enConstruir;

function descargarExcelNomina() {
  if (typeof XLSX === 'undefined') { showNotif('No se pudo cargar el generador de Excel. Revisa tu conexión y recarga la página.', 'error'); return; }
  const desde = document.getElementById('en-desde').value, hasta = document.getElementById('en-hasta').value;
  if (!desde || !hasta || desde > hasta) { showNotif('Revisa las fechas del período', 'error'); return; }
  const empresa = document.getElementById('en-empresa').value;
  const soloAprobadas = document.getElementById('en-estado').value === 'aprobadas';
  const { hojas } = enConstruir({ desde, hasta, empresa, soloAprobadas,
    retirados: document.getElementById('en-retirados').checked });

  const nomEmpresa = empresa ? ((SC.empresas || []).find(e => e.id === empresa)?.name || empresa) : 'Todas';
  const wb = XLSX.utils.book_new();
  const info = [['Special Car — Información para nómina'], [],
    ['Período', `${desde} a ${hasta}`], ['Empresa', nomEmpresa],
    ['Solicitudes', soloAprobadas ? 'Solo aprobadas' : 'Todas'],
    ['Generado', new Date().toLocaleString('es-CO')], ['Por', SC.user?.name || ''], [],
    ['Los días de cada solicitud se cuentan solo dentro del período. Los días hábiles de vacaciones siguen el horario de cada colaborador.'],
    ['El diagnóstico de las incapacidades no se incluye por ser información de salud reservada.']];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(info), 'Información');
  Object.entries(hojas).forEach(([nombre, filas]) => {
    const ws = filas.length ? XLSX.utils.json_to_sheet(filas) : XLSX.utils.aoa_to_sheet([['Sin registros en el período']]);
    if (filas.length) {
      const cols = Object.keys(filas[0]);
      ws['!cols'] = cols.map(c => ({ wch: Math.min(40, Math.max(c.length, ...filas.slice(0, 200).map(f => String(f[c] ?? '').length)) + 2) }));
      ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: filas.length, c: cols.length - 1 } }) };
    }
    XLSX.utils.book_append_sheet(wb, ws, nombre.slice(0, 31));
  });
  const sufijo = empresa ? '_' + nomEmpresa.replace(/[^\w]+/g, '_').slice(0, 20) : '';
  XLSX.writeFile(wb, `Nomina_${desde}_a_${hasta}${sufijo}.xlsx`);
  if (typeof registrarAuditoria === 'function') registrarAuditoria('exportar', 'nomina', `${desde}_${hasta}`, 'Excel para nómina');
  closeModal('modal-export-nomina');
  showNotif('📊 Excel descargado: resumen por colaborador y una hoja por cada tipo de novedad');
}
window.descargarExcelNomina = descargarExcelNomina;
