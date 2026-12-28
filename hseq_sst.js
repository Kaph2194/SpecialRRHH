// ═══════════════════════════════════════════════════════════════
// SPECIAL RRHH — HSEQ · Estándares mínimos del SG-SST
// Resolución 0312 de 2019 del Ministerio del Trabajo
//
//   · Tabla de valores (art. 27): 60 ítems, 7 estándares, ciclo PHVA,
//     100 puntos. Cumple o No aplica (justificado) = valor del ítem;
//     No cumple = 0.
//   · Planes de mejoramiento según el resultado (art. 28):
//     < 60 % crítico · 60–85 % moderadamente aceptable · > 85 % aceptable.
//   · Una autoevaluación por empresa y año, con evidencias por ítem,
//     plan de mejoramiento, histórico y exportación a Excel.
//
// Tabla: sst_evaluaciones (supabase_sst_0312.sql). Evidencias en el
// almacén privado 'sig', carpeta sst/ (usa sigSubir/sigAbrir/sigBorrar
// de pesv.js). Edita quien gestiona HSEQ; Gerencia y Jurídica consultan.
// ═══════════════════════════════════════════════════════════════

// ─── Tabla de valores (art. 27) ─────────────────────────────────
// [código, ítem, valor, criterio de verificación (resumen)]
const SST_ESTANDARES = [
  { n: 'I', ciclo: 'PLANEAR', nombre: 'Recursos', peso: 10, grupos: [
    { nombre: 'Recursos financieros, técnicos, humanos y de otra índole para coordinar y desarrollar el SG-SST', peso: 4, items: [
      ['1.1.1', 'Responsable del Sistema de Gestión de Seguridad y Salud en el Trabajo SG-SST', 0.5, 'Documento de asignación del responsable con funciones, y soporte de su formación y licencia en SST.'],
      ['1.1.2', 'Responsabilidades en el Sistema de Gestión de SST', 0.5, 'Documento con las responsabilidades en SST asignadas a todos los niveles de la organización.'],
      ['1.1.3', 'Asignación de recursos para el Sistema de Gestión en SST', 0.5, 'Evidencia de recursos financieros, técnicos y humanos asignados al SG-SST.'],
      ['1.1.4', 'Afiliación al Sistema General de Riesgos Laborales', 0.5, 'Planillas de pago de seguridad social que muestren la afiliación de todos los trabajadores a la ARL.'],
      ['1.1.5', 'Identificación de trabajadores que realicen actividades de alto riesgo y cotización de pensión especial', 0.5, 'Listado de trabajadores en actividades de alto riesgo y soporte de cotización especial a pensión, si aplica.'],
      ['1.1.6', 'Conformación del COPASST', 0.5, 'Actas de elección y conformación del COPASST vigente y de sus reuniones mensuales.'],
      ['1.1.7', 'Capacitación de los integrantes del COPASST', 0.5, 'Soportes de capacitación a los integrantes del COPASST para el cumplimiento de sus funciones.'],
      ['1.1.8', 'Conformación del Comité de Convivencia', 0.5, 'Acta de conformación del Comité de Convivencia Laboral vigente y actas de sus reuniones.'],
    ] },
    { nombre: 'Capacitación en el Sistema de Gestión de SST', peso: 6, items: [
      ['1.2.1', 'Programa de capacitación de promoción y prevención (PYP)', 2, 'Programa de capacitación anual en PYP con cobertura de todos los niveles y su ejecución.'],
      ['1.2.2', 'Inducción y reinducción en el SG-SST, actividades de promoción y prevención', 2, 'Registros de inducción y reinducción en SST a trabajadores, contratistas y temporales.'],
      ['1.2.3', 'Responsables del SG-SST con curso virtual de 50 horas', 2, 'Certificado del curso virtual de 50 horas del responsable del SG-SST.'],
    ] },
  ] },
  { n: 'II', ciclo: 'PLANEAR', nombre: 'Gestión integral del Sistema de Gestión de SST', peso: 15, grupos: [
    { nombre: 'Gestión integral', peso: 15, items: [
      ['2.1.1', 'Política del SG-SST firmada, fechada y comunicada al COPASST', 1, 'Política escrita, firmada por el representante legal, fechada, divulgada y revisada.'],
      ['2.2.1', 'Objetivos definidos, claros, medibles, cuantificables, con metas, documentados y revisados', 1, 'Objetivos del SG-SST coherentes con la política, con metas e indicadores.'],
      ['2.3.1', 'Evaluación e identificación de prioridades', 1, 'Autoevaluación anual de estándares mínimos y priorización para el plan de trabajo.'],
      ['2.4.1', 'Plan que identifica objetivos, metas, responsabilidades, recursos, con cronograma y firmado', 2, 'Plan anual de trabajo firmado por el empleador y el responsable, con cronograma y recursos.'],
      ['2.5.1', 'Archivo o retención documental del SG-SST', 2, 'Sistema de archivo y conservación de los documentos del SG-SST (mínimo 20 años para los que exige la ley).'],
      ['2.6.1', 'Rendición sobre el desempeño', 1, 'Mecanismo y registros de rendición de cuentas en SST de quienes tienen responsabilidades.'],
      ['2.7.1', 'Matriz legal', 2, 'Matriz legal actualizada con las normas aplicables en SST y riesgos laborales.'],
      ['2.8.1', 'Mecanismos de comunicación y autorreporte en SG-SST', 1, 'Canales para recibir y responder comunicaciones y autorreportes de condiciones de salud y trabajo.'],
      ['2.9.1', 'Identificación y evaluación para la adquisición de productos y servicios en SG-SST', 1, 'Procedimiento de compras que considera los requisitos de SST.'],
      ['2.10.1', 'Evaluación y selección de proveedores y contratistas', 2, 'Criterios de SST en la evaluación y selección de proveedores y contratistas.'],
      ['2.11.1', 'Evaluación del impacto de cambios internos y externos en el SG-SST', 1, 'Procedimiento de gestión del cambio y registros de su aplicación.'],
    ] },
  ] },
  { n: 'III', ciclo: 'HACER', nombre: 'Gestión de la salud', peso: 20, grupos: [
    { nombre: 'Condiciones de salud en el trabajo', peso: 9, items: [
      ['3.1.1', 'Descripción sociodemográfica y diagnóstico de condiciones de salud', 1, 'Perfil sociodemográfico actualizado y diagnóstico de condiciones de salud de los trabajadores.'],
      ['3.1.2', 'Actividades de promoción y prevención en salud', 1, 'Actividades de medicina del trabajo y PYP definidas según el diagnóstico de salud.'],
      ['3.1.3', 'Información al médico de los perfiles de cargo', 1, 'Comunicación al médico de los perfiles de cargo y la exposición a peligros.'],
      ['3.1.4', 'Realización de las evaluaciones médicas ocupacionales (peligros, periodicidad, comunicación al trabajador)', 1, 'Evaluaciones de ingreso, periódicas y de egreso según los peligros, y comunicación de resultados.'],
      ['3.1.5', 'Custodia de historias clínicas', 1, 'Constancia de que las historias clínicas están bajo custodia de la IPS o el médico responsable.'],
      ['3.1.6', 'Restricciones y recomendaciones médico-laborales', 1, 'Seguimiento y cumplimiento de restricciones y recomendaciones médicas.'],
      ['3.1.7', 'Estilos de vida y entornos saludables (tabaquismo, alcoholismo, farmacodependencia y otros)', 1, 'Programa de estilos de vida saludable y prevención de consumo de sustancias.'],
      ['3.1.8', 'Agua potable, servicios sanitarios y disposición de basuras', 1, 'Suministro de agua potable, servicios sanitarios y manejo de basuras.'],
      ['3.1.9', 'Eliminación adecuada de residuos sólidos, líquidos o gaseosos', 1, 'Gestión y disposición adecuada de los residuos que genera la empresa.'],
    ] },
    { nombre: 'Registro, reporte e investigación de enfermedades laborales, incidentes y accidentes de trabajo', peso: 5, items: [
      ['3.2.1', 'Reporte de accidentes de trabajo y enfermedades laborales a la ARL, EPS y Dirección Territorial del Ministerio del Trabajo', 2, 'Reportes FURAT/FUREL dentro de los 2 días hábiles siguientes y reporte al Ministerio cuando aplique.'],
      ['3.2.2', 'Investigación de incidentes, accidentes y enfermedades laborales', 2, 'Investigaciones dentro de los 15 días siguientes con el COPASST, causas y acciones.'],
      ['3.2.3', 'Registro y análisis estadístico de accidentes y enfermedades laborales', 1, 'Registro estadístico de eventos y análisis para la toma de decisiones.'],
    ] },
    { nombre: 'Mecanismos de vigilancia de las condiciones de salud de los trabajadores', peso: 6, items: [
      ['3.3.1', 'Medición de la frecuencia de los incidentes, accidentes de trabajo y enfermedad laboral', 1, 'Indicador de frecuencia de accidentalidad calculado mensualmente.'],
      ['3.3.2', 'Medición de la severidad de los accidentes de trabajo y enfermedad laboral', 1, 'Indicador de severidad de accidentalidad calculado mensualmente.'],
      ['3.3.3', 'Medición de la mortalidad por accidentes de trabajo y enfermedad laboral', 1, 'Indicador de proporción de accidentes mortales calculado anualmente.'],
      ['3.3.4', 'Medición de la prevalencia de incidentes, accidentes de trabajo y enfermedad laboral', 1, 'Indicador de prevalencia de enfermedad laboral calculado anualmente.'],
      ['3.3.5', 'Medición de la incidencia de incidentes, accidentes de trabajo y enfermedad laboral', 1, 'Indicador de incidencia de enfermedad laboral calculado anualmente.'],
      ['3.3.6', 'Medición del ausentismo por incidentes, accidentes de trabajo y enfermedad laboral', 1, 'Indicador de ausentismo por causa médica calculado mensualmente.'],
    ] },
  ] },
  { n: 'IV', ciclo: 'HACER', nombre: 'Gestión de peligros y riesgos', peso: 30, grupos: [
    { nombre: 'Identificación de peligros, evaluación y valoración de riesgos', peso: 15, items: [
      ['4.1.1', 'Metodología para la identificación de peligros, evaluación y valoración de los riesgos', 4, 'Metodología documentada aplicada a todos los procesos, actividades rutinarias y no rutinarias.'],
      ['4.1.2', 'Identificación de peligros con participación de todos los niveles de la empresa', 4, 'Matriz de peligros actualizada (al menos anual) con participación de trabajadores y COPASST.'],
      ['4.1.3', 'Identificación y priorización de la naturaleza de los peligros (metodología adicional, cancerígenos y otros)', 3, 'Identificación de sustancias cancerígenas o de toxicidad aguda y su control, si aplica.'],
      ['4.1.4', 'Realización de mediciones ambientales, químicos, físicos y biológicos', 4, 'Mediciones ambientales según los peligros identificados y su análisis con el COPASST.'],
    ] },
    { nombre: 'Medidas de prevención y control para intervenir los peligros y riesgos', peso: 15, items: [
      ['4.2.1', 'Se implementan las medidas de prevención y control de peligros y riesgos identificados', 2.5, 'Medidas de control ejecutadas según la jerarquía (eliminación, sustitución, ingeniería, administrativos, EPP).'],
      ['4.2.2', 'Se verifica la aplicación por parte de los trabajadores de las medidas de prevención y control', 2.5, 'Verificación de que los trabajadores aplican los controles definidos.'],
      ['4.2.3', 'Elaboración de procedimientos, instructivos, fichas y protocolos', 2.5, 'Procedimientos e instructivos de trabajo seguro para las actividades con peligros prioritarios.'],
      ['4.2.4', 'Realización de inspecciones a instalaciones, maquinaria o equipos con participación del COPASST', 2.5, 'Programa e informes de inspecciones con participación del COPASST.'],
      ['4.2.5', 'Mantenimiento periódico de instalaciones, equipos, máquinas y herramientas', 2.5, 'Programa y registros de mantenimiento preventivo y correctivo.'],
      ['4.2.6', 'Entrega de elementos de protección personal (EPP) y capacitación en su uso adecuado', 2.5, 'Registros de entrega, reposición y capacitación en EPP, verificado también con contratistas.'],
    ] },
  ] },
  { n: 'V', ciclo: 'HACER', nombre: 'Gestión de amenazas', peso: 10, grupos: [
    { nombre: 'Plan de prevención, preparación y respuesta ante emergencias', peso: 10, items: [
      ['5.1.1', 'Se cuenta con el Plan de Prevención, Preparación y Respuesta ante emergencias', 5, 'Plan de emergencias con análisis de amenazas y vulnerabilidad, divulgado y con simulacro anual.'],
      ['5.1.2', 'Brigada de prevención conformada, capacitada y dotada', 5, 'Brigada conformada, entrenada y con la dotación necesaria.'],
    ] },
  ] },
  { n: 'VI', ciclo: 'VERIFICAR', nombre: 'Verificación del SG-SST', peso: 5, grupos: [
    { nombre: 'Gestión y resultados del SG-SST', peso: 5, items: [
      ['6.1.1', 'Definición de indicadores del SG-SST de acuerdo con las condiciones de la empresa', 1.25, 'Indicadores de estructura, proceso y resultado definidos y medidos.'],
      ['6.1.2', 'La empresa adelanta auditoría por lo menos una vez al año', 1.25, 'Programa e informe de auditoría anual del SG-SST.'],
      ['6.1.3', 'Revisión anual de la alta dirección, resultados de la auditoría', 1.25, 'Acta de revisión por la dirección con los resultados de la auditoría.'],
      ['6.1.4', 'Planificación de la auditoría con el COPASST', 1.25, 'Evidencia de la planificación de la auditoría con el COPASST.'],
    ] },
  ] },
  { n: 'VII', ciclo: 'ACTUAR', nombre: 'Mejoramiento', peso: 10, grupos: [
    { nombre: 'Acciones preventivas y correctivas con base en los resultados del SG-SST', peso: 10, items: [
      ['7.1.1', 'Definición de acciones preventivas y correctivas con base en los resultados del SG-SST', 2.5, 'Acciones definidas a partir de indicadores, auditoría y revisión por la dirección.'],
      ['7.1.2', 'Acciones de mejora conforme a la revisión de la alta dirección', 2.5, 'Ejecución de las mejoras que resultan de la revisión por la dirección.'],
      ['7.1.3', 'Acciones de mejora con base en investigaciones de accidentes de trabajo y enfermedades laborales', 2.5, 'Ejecución de las acciones derivadas de las investigaciones.'],
      ['7.1.4', 'Elaboración del plan de mejoramiento e implementación de medidas y acciones correctivas solicitadas por autoridades y ARL', 2.5, 'Plan de mejoramiento y cumplimiento de requerimientos de autoridades y de la ARL.'],
    ] },
  ] },
];
const SST_ITEMS = SST_ESTANDARES.flatMap(es => es.grupos.flatMap(g => g.items.map(([cod, txt, val, crit]) => ({ cod, txt, val, crit, est: es.n, ciclo: es.ciclo, grupo: g.nombre }))));
const SST_CICLOS = ['PLANEAR', 'HACER', 'VERIFICAR', 'ACTUAR'];
const SST_ESTADOS = { cumple: { t: 'Cumple totalmente', c: '#16a34a', i: '✅' }, no_cumple: { t: 'No cumple', c: '#dc2626', i: '❌' }, no_aplica: { t: 'No aplica', c: '#64748b', i: '➖' } };
const SST_MAX_BYTES = 10 * 1024 * 1024;

// Artículo 28: qué exige cada resultado
const SST_RANGOS = [
  { k: 'critico', min: 0, max: 60, t: 'Crítico', c: '#dc2626', acciones: [
    'Realizar y tener a disposición del Ministerio del Trabajo un plan de mejoramiento de inmediato.',
    'Enviar a la ARL un reporte de avances del plan a más tardar 3 meses después de la autoevaluación.',
    'Seguimiento anual y plan de visita del Ministerio del Trabajo.'] },
  { k: 'moderado', min: 60, max: 85, t: 'Moderadamente aceptable', c: '#f59e0b', acciones: [
    'Realizar y tener a disposición del Ministerio del Trabajo un plan de mejoramiento.',
    'Enviar a la ARL un reporte de avances del plan a más tardar 6 meses después de la autoevaluación.',
    'Plan de visita del Ministerio del Trabajo.'] },
  { k: 'aceptable', min: 85, max: 101, t: 'Aceptable', c: '#16a34a', acciones: [
    'Mantener la calificación y las evidencias a disposición del Ministerio del Trabajo.',
    'Incluir en el plan anual de trabajo las mejoras detectadas en la evaluación.'] },
];
// «Mayor a 85 %» es aceptable; 85 % exacto sigue siendo moderadamente aceptable
const sstRango = p => p > 85 ? SST_RANGOS[2] : p >= 60 ? SST_RANGOS[1] : SST_RANGOS[0];

// ─── Estado ─────────────────────────────────────────────────────
const SST = { evals: [], cargado: false, error: '', empresa: 'emp1', actual: null, tab: 'evaluacion', abiertos: new Set(['I']), guardarT: null };
try { SST.empresa = localStorage.getItem('sc_sst_empresa') || 'emp1'; } catch (e) {}

const sstEsc = s => (typeof VZ !== 'undefined' ? VZ.esc(s) : String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
const sstNum = (v, d = 1) => (Math.round((Number(v) || 0) * 10 ** d) / 10 ** d).toLocaleString('es-CO');
const sstDom = cod => cod.replace(/\./g, '_');
const sstHoy = () => (typeof hoyISO === 'function' ? hoyISO() : new Date().toISOString().slice(0, 10));
function sstPuedeEditar() { return typeof puedeGestionarHSEQ === 'function' && puedeGestionarHSEQ(); }
function sstPuedeVer()    { return typeof puedeVerHSEQ === 'function' && puedeVerHSEQ(); }
window.sstPuedeEditar = sstPuedeEditar;

function sstDesdeFila(r) {
  return { id: r.id, empresaId: r.empresa_id || 'emp1', anio: r.anio, fecha: r.fecha || '', responsable: r.responsable || '',
    trabajadores: r.trabajadores ?? '', claseRiesgo: r.clase_riesgo || '', estado: r.estado || 'en_curso',
    respuestas: r.respuestas || {}, acciones: Array.isArray(r.acciones) ? r.acciones : [], resumen: r.resumen || {},
    actualizadoPor: r.actualizado_por || '', updatedAt: r.updated_at || '' };
}
function sstFila(ev) {
  const c = sstCalcular(ev);
  return { id: ev.id, empresa_id: ev.empresaId, anio: ev.anio, fecha: ev.fecha || null, responsable: ev.responsable || '',
    trabajadores: ev.trabajadores === '' || ev.trabajadores == null ? null : Number(ev.trabajadores), clase_riesgo: ev.claseRiesgo || '',
    estado: ev.estado || 'en_curso', respuestas: ev.respuestas || {}, acciones: ev.acciones || [],
    resumen: { total: c.total, clasificacion: c.rango.k, calificados: c.calificados, porEstandar: c.porEstandar, porCiclo: c.porCiclo },
    actualizado_por: SC.user?.name || '' };
}

// ─── Calificación ───────────────────────────────────────────────
function sstPuntaje(it, r) {
  if (!r?.e) return 0;
  if (r.e === 'cumple') return it.val;
  if (r.e === 'no_aplica') return String(r.just || '').trim() ? it.val : 0;   // sin justificación no suma
  return 0;
}
function sstCalcular(ev) {
  const resp = ev?.respuestas || {};
  let total = 0, calificados = 0, noCumple = 0, noAplica = 0, sinJust = 0, conEvidencia = 0;
  const porEstandar = {}, porCiclo = {};
  SST_ESTANDARES.forEach(es => { porEstandar[es.n] = { obt: 0, max: es.peso }; });
  SST_CICLOS.forEach(c => { porCiclo[c] = { obt: 0, max: 0 }; });
  SST_ITEMS.forEach(it => {
    const r = resp[it.cod]; const p = sstPuntaje(it, r);
    total += p; porEstandar[it.est].obt += p;
    porCiclo[it.ciclo].obt += p; porCiclo[it.ciclo].max += it.val;
    if (r?.e) calificados++;
    if (r?.e === 'no_cumple') noCumple++;
    if (r?.e === 'no_aplica') { noAplica++; if (!String(r.just || '').trim()) sinJust++; }
    if ((r?.evidencias || []).length) conEvidencia++;
  });
  total = Math.round(total * 100) / 100;
  Object.values(porEstandar).forEach(v => { v.obt = Math.round(v.obt * 100) / 100; });
  Object.values(porCiclo).forEach(v => { v.obt = Math.round(v.obt * 100) / 100; v.max = Math.round(v.max * 100) / 100; });
  return { total, rango: sstRango(total), calificados, noCumple, noAplica, sinJust, conEvidencia, porEstandar, porCiclo };
}
window.sstCalcular = sstCalcular;

// ─── Carga y guardado ───────────────────────────────────────────
async function sstCargar() {
  const r = await sbFetch('sst_evaluaciones', 'GET', null, '?select=*&order=anio.desc');
  if (r === null) { SST.error = 'tabla'; SST.cargado = true; return; }
  SST.evals = r.map(sstDesdeFila); SST.error = ''; SST.cargado = true;
  if (!(SC.empresas || []).some(e => e.id === SST.empresa)) SST.empresa = 'emp1';
  if (!SST.actual || !sstEvalsEmpresa().some(e => e.id === SST.actual)) SST.actual = sstEvalsEmpresa()[0]?.id || null;
}
const sstEvalsEmpresa = () => SST.evals.filter(e => e.empresaId === SST.empresa).sort((a, b) => b.anio - a.anio);
const sstEval = () => sstEvalsEmpresa().find(e => e.id === SST.actual) || null;

function sstGuardar(ev, inmediato = false) {
  if (!sstPuedeEditar() || !ev) return Promise.resolve(null);
  clearTimeout(SST.guardarT);
  const ejecutar = async () => {
    const r = await sbFetch('sst_evaluaciones', 'POST', sstFila(ev), '?on_conflict=id', { 'Prefer': 'resolution=merge-duplicates,return=minimal' });
    ev.updatedAt = new Date().toISOString(); ev.actualizadoPor = SC.user?.name || '';
    const st = document.getElementById('sst-guardado');
    if (st) st.textContent = r === null ? '⚠️ No se pudo guardar' : `✓ Guardado ${new Date().toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' })}`;
    return r;
  };
  if (inmediato) return ejecutar();
  const st = document.getElementById('sst-guardado'); if (st) st.textContent = 'Guardando…';
  SST.guardarT = setTimeout(ejecutar, 700);
  return Promise.resolve(true);
}

// ═══════════════════════════════════════════════════════════════
// VISTA PRINCIPAL (pestaña del módulo HSEQ)
// ═══════════════════════════════════════════════════════════════
let sstContenedor = null;
async function renderSST(container) {
  if (container) sstContenedor = container;
  const el = sstContenedor; if (!el) return;
  if (!sstPuedeVer()) { el.innerHTML = VZ.empty('No tienes acceso a los estándares mínimos del SG-SST.'); return; }
  if (!SST.cargado) { el.innerHTML = '<div class="vz-empty">Cargando estándares mínimos…</div>'; await sstCargar(); }
  if (SST.error === 'tabla') {
    el.innerHTML = VZ.empty('La evaluación de estándares mínimos aún no está habilitada en la base de datos (falta aplicar supabase_sst_0312.sql).');
    return;
  }
  const ev = sstEval();
  const edita = sstPuedeEditar();
  const empresas = (SC.empresas || []).map(e => `<option value="${sstEsc(e.id)}" ${e.id === SST.empresa ? 'selected' : ''}>${sstEsc(e.name)}</option>`).join('');
  const anios = sstEvalsEmpresa().map(e => `<option value="${sstEsc(e.id)}" ${e.id === SST.actual ? 'selected' : ''}>${e.anio}${e.estado === 'cerrada' ? ' · cerrada' : ''}</option>`).join('');

  const cabecera = `
    <div class="glass-card p-4 mb-4" style="display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end;justify-content:space-between">
      <div>
        <div style="font-weight:800;font-size:16px;color:var(--navy)">📋 Estándares mínimos del SG-SST</div>
        <div class="text-xs text-muted">Resolución 0312 de 2019 · 60 ítems · ciclo PHVA · autoevaluación anual</div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end">
        <div><label class="form-label text-xs">Empresa</label><select class="form-select" id="sst-empresa" style="min-width:210px" onchange="sstCambiarEmpresa(this.value)">${empresas}</select></div>
        ${anios ? `<div><label class="form-label text-xs">Año</label><select class="form-select" id="sst-anio" onchange="sstCambiarEval(this.value)">${anios}</select></div>` : ''}
        ${edita ? `<button class="btn btn-primary btn-sm" onclick="sstNuevaEvaluacion()">+ Nueva autoevaluación</button>` : ''}
        ${ev ? `<button class="btn btn-ghost btn-sm" onclick="sstExportarExcel()">⬇️ Excel</button>` : ''}
      </div>
    </div>`;

  if (!ev) {
    el.innerHTML = cabecera + `<div class="glass-card p-6 text-center">
      <div style="font-size:42px">📋</div>
      <div style="font-weight:700;margin:6px 0">Aún no hay autoevaluación de estándares mínimos para esta empresa</div>
      <div class="text-sm text-muted mb-3">La Resolución 0312 pide autoevaluar el SG-SST cada año, con el plan de mejoramiento que corresponda al resultado.</div>
      ${edita ? `<button class="btn btn-primary" onclick="sstNuevaEvaluacion()">Iniciar la autoevaluación ${new Date().getFullYear()}</button>` : '<div class="text-sm text-muted">HSEQ aún no la ha iniciado.</div>'}
    </div>`;
    return;
  }

  const c = sstCalcular(ev);
  const pend = 60 - c.calificados;
  const accAbiertas = (ev.acciones || []).filter(a => a.estado !== 'cerrada').length;
  const accVencidas = (ev.acciones || []).filter(a => a.estado !== 'cerrada' && a.fechaLimite && a.fechaLimite < sstHoy()).length;
  const lectura = !edita ? `<div class="readonly-banner mb-4"><span>🔒</span><span>Solo consulta. HSEQ califica los ítems, carga las evidencias y gestiona el plan de mejoramiento.</span></div>` : '';
  const cerrada = ev.estado === 'cerrada';
  const dis = edita && !cerrada ? '' : 'disabled';

  const resumen = `
    <div class="mb-4" style="display:grid;grid-template-columns:minmax(220px,1fr) 2fr;gap:14px">
      <div class="glass-card p-4" style="text-align:center">
        ${VZ.gauge(c.total, { label: 'Calificación ' + ev.anio, size: 190 })}
        <div id="sst-rango" style="display:inline-block;margin-top:6px;padding:4px 12px;border-radius:99px;font-weight:700;color:#fff;background:${c.rango.c}">${sstEsc(c.rango.t)}</div>
        <div class="text-xs text-muted mt-2">${sstNum(c.total, 2)} de 100 puntos · ${c.calificados}/60 ítems calificados</div>
        <div class="text-xs mt-1" id="sst-guardado" style="color:var(--text-muted)">${ev.updatedAt ? 'Actualizado ' + new Date(ev.updatedAt).toLocaleString('es-CO') + (ev.actualizadoPor ? ' · ' + sstEsc(ev.actualizadoPor) : '') : ''}</div>
      </div>
      <div class="glass-card p-4">
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px" class="mb-3">
          ${VZ.kpi({ label: 'Pendientes por calificar', value: pend, tone: pend ? 'amber' : 'green', icon: '📝' })}
          ${VZ.kpi({ label: 'No cumple', value: c.noCumple, tone: c.noCumple ? 'red' : 'green', icon: '❌' })}
          ${VZ.kpi({ label: 'Con evidencias', value: `${c.conEvidencia}/60`, tone: 'blue', icon: '📎' })}
          ${VZ.kpi({ label: 'Acciones abiertas', value: accAbiertas, sub: accVencidas ? accVencidas + ' vencidas' : '', tone: accVencidas ? 'red' : 'navy', icon: '🛠', onclick: "sstTab('plan')" })}
        </div>
        <div style="font-weight:700;font-size:13px;margin-bottom:4px">Qué exige este resultado (art. 28)</div>
        <ul class="text-sm" style="margin:0 0 0 18px">${c.rango.acciones.map(a => `<li>${sstEsc(a)}</li>`).join('')}</ul>
        ${c.sinJust ? `<div class="text-xs mt-2" style="color:#b45309">⚠️ ${c.sinJust} ítem(s) marcados «No aplica» sin justificación: no suman hasta que se justifiquen.</div>` : ''}
      </div>
    </div>
    <div class="glass-card p-4 mb-4">
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:18px">
        <div><div style="font-weight:700;font-size:13px;margin-bottom:8px">Por ciclo PHVA</div>
          ${SST_CICLOS.map(cl => { const v = c.porCiclo[cl]; const p = v.max ? v.obt / v.max * 100 : 0;
            return `<div class="mb-2"><div class="text-xs" style="display:flex;justify-content:space-between"><b>${cl}</b><span>${sstNum(v.obt, 2)} / ${sstNum(v.max, 2)}</span></div>${VZ.progress(p)}</div>`; }).join('')}</div>
        <div><div style="font-weight:700;font-size:13px;margin-bottom:8px">Por estándar</div>
          ${SST_ESTANDARES.map(es => { const v = c.porEstandar[es.n]; const p = v.max ? v.obt / v.max * 100 : 0;
            return `<div class="mb-2"><div class="text-xs" style="display:flex;justify-content:space-between"><span>${es.n}. ${sstEsc(es.nombre)}</span><span>${sstNum(v.obt, 2)} / ${es.peso}</span></div>${VZ.progress(p)}</div>`; }).join('')}</div>
      </div>
    </div>`;

  const trab = Number(ev.trabajadores);
  const datos = `
    <div class="glass-card p-4 mb-4" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px">
      <div><label class="form-label text-xs">Fecha de la autoevaluación</label><input type="date" class="form-input" value="${sstEsc(ev.fecha)}" ${dis} onchange="sstDato('fecha', this.value)"></div>
      <div><label class="form-label text-xs">Responsable del SG-SST</label><input class="form-input" value="${sstEsc(ev.responsable)}" ${dis} onchange="sstDato('responsable', this.value)" placeholder="Nombre y licencia"></div>
      <div><label class="form-label text-xs">Número de trabajadores</label><input type="number" min="0" class="form-input" value="${sstEsc(ev.trabajadores)}" ${dis} onchange="sstDato('trabajadores', this.value)"></div>
      <div><label class="form-label text-xs">Clase de riesgo</label><select class="form-select" ${dis} onchange="sstDato('claseRiesgo', this.value)">
        ${['', 'I', 'II', 'III', 'IV', 'V'].map(x => `<option value="${x}" ${x === ev.claseRiesgo ? 'selected' : ''}>${x || '—'}</option>`).join('')}</select></div>
      <div style="display:flex;align-items:flex-end;gap:6px">
        ${edita ? (cerrada
          ? `<button class="btn btn-ghost btn-sm" onclick="sstCerrar(false)">🔓 Reabrir</button>`
          : `<button class="btn btn-ghost btn-sm" onclick="sstCerrar(true)" title="Deja la evaluación en solo lectura">🔒 Cerrar evaluación</button>`) : ''}
        ${cerrada ? '<span class="badge badge-grey">Cerrada</span>' : ''}
      </div>
      ${trab > 0 && trab <= 50 && ['I', 'II', 'III'].includes(ev.claseRiesgo)
        ? `<div class="text-xs" style="grid-column:1/-1;color:#b45309">ℹ️ Con ${trab} trabajadores y riesgo ${sstEsc(ev.claseRiesgo)}, la empresa se rige por ${trab <= 10 ? 'los 7' : 'los 21'} estándares de su grupo; los ítems que no le apliquen se marcan «No aplica» con su justificación y suman el valor del ítem.</div>` : ''}
    </div>`;

  const tabs = [['evaluacion', '📝 Evaluación por ítems'], ['plan', `🛠 Plan de mejoramiento (${(ev.acciones || []).length})`], ['historico', '📈 Histórico']];
  el.innerHTML = cabecera + lectura + resumen + datos + `
    <div class="tabs mb-3" id="sst-tabs">${tabs.map(([k, l]) => `<div class="tab ${k === SST.tab ? 'active' : ''}" onclick="sstTab('${k}')">${l}</div>`).join('')}</div>
    <div id="sst-tab"></div>`;
  sstPintarTab();
}
window.renderSST = renderSST;

function sstTab(t) { SST.tab = t; document.querySelectorAll('#sst-tabs .tab').forEach(x => x.classList.toggle('active', x.getAttribute('onclick').includes(`'${t}'`))); sstPintarTab(); }
function sstPintarTab() {
  const el = document.getElementById('sst-tab'); const ev = sstEval(); if (!el || !ev) return;
  if (SST.tab === 'plan') el.innerHTML = sstHtmlPlan(ev);
  else if (SST.tab === 'historico') el.innerHTML = sstHtmlHistorico();
  else el.innerHTML = sstHtmlEvaluacion(ev);
}
window.sstTab = sstTab; window.sstPintarTab = sstPintarTab;

// ─── Evaluación por ítems ───────────────────────────────────────
function sstHtmlEvaluacion(ev) {
  const edita = sstPuedeEditar() && ev.estado !== 'cerrada';
  const c = sstCalcular(ev);
  return `
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">
      <input class="form-input" style="max-width:320px" placeholder="🔎 Buscar ítem (código o texto)" oninput="sstFiltrar(this.value)">
      <select class="form-select" style="max-width:220px" onchange="sstFiltrarEstado(this.value)">
        <option value="">Todos los ítems</option><option value="pendiente">Pendientes por calificar</option>
        <option value="no_cumple">No cumple</option><option value="no_aplica">No aplica</option><option value="cumple">Cumple</option><option value="sin_evidencia">Sin evidencias</option></select>
      <button class="btn btn-ghost btn-sm" onclick="sstExpandir(true)">Expandir todo</button>
      <button class="btn btn-ghost btn-sm" onclick="sstExpandir(false)">Contraer todo</button>
    </div>
    ${SST_ESTANDARES.map(es => {
      const v = c.porEstandar[es.n]; const abierto = SST.abiertos.has(es.n);
      const items = es.grupos.flatMap(g => g.items);
      const calif = items.filter(([cod]) => ev.respuestas?.[cod]?.e).length;
      return `<div class="glass-card mb-3" style="overflow:hidden">
        <div style="display:flex;align-items:center;gap:10px;padding:12px 16px;cursor:pointer;background:rgba(17,31,77,.04)" onclick="sstToggle('${es.n}')">
          <span style="font-size:11px;font-weight:800;color:#fff;background:var(--navy);border-radius:6px;padding:2px 7px">${es.ciclo}</span>
          <div style="flex:1"><b>${es.n}. ${sstEsc(es.nombre)}</b> <span class="text-xs text-muted">(${es.peso} %)</span>
            <div class="text-xs text-muted">${calif}/${items.length} calificados · ${sstNum(v.obt, 2)} de ${es.peso} puntos</div></div>
          <div style="width:140px">${VZ.progress(v.max ? v.obt / v.max * 100 : 0)}</div>
          <span>${abierto ? '▲' : '▼'}</span>
        </div>
        ${abierto ? es.grupos.map(g => `
          <div style="padding:8px 16px 2px;font-size:12px;font-weight:700;color:var(--navy)">${sstEsc(g.nombre)} <span class="text-muted">(${g.peso} %)</span></div>
          ${g.items.map(([cod]) => sstHtmlItem(ev, SST_ITEMS.find(i => i.cod === cod), edita)).join('')}`).join('') : ''}
      </div>`;
    }).join('')}`;
}
function sstHtmlItem(ev, it, edita) {
  const r = ev.respuestas?.[it.cod] || {};
  const evid = r.evidencias || [];
  const pts = sstPuntaje(it, r);
  const btn = (k) => { const s = SST_ESTADOS[k]; const on = r.e === k;
    return `<button class="btn btn-sm" ${edita ? '' : 'disabled'} onclick="sstCalificar('${it.cod}','${k}')" data-k="${k}"
      style="border:1px solid ${s.c};${on ? `background:${s.c};color:#fff` : `background:#fff;color:${s.c}`}">${s.i} ${s.t}</button>`; };
  return `<div class="sst-item" data-cod="${it.cod}" data-e="${r.e || 'pendiente'}" data-ev="${evid.length ? 1 : 0}"
      data-txt="${sstEsc((it.cod + ' ' + it.txt).toLowerCase())}" id="sst-it-${sstDom(it.cod)}"
      style="padding:10px 16px;border-top:1px solid var(--navy-border)">
    <div style="display:flex;gap:10px;align-items:flex-start;flex-wrap:wrap">
      <div style="flex:1;min-width:260px">
        <div><b>${it.cod}</b> ${sstEsc(it.txt)} <span class="text-xs text-muted">· valor ${sstNum(it.val, 2)}</span></div>
        <div class="text-xs text-muted" style="margin-top:2px">🔍 ${sstEsc(it.crit)}</div>
      </div>
      <div style="text-align:right;min-width:70px"><div style="font-weight:800;color:${r.e ? (pts ? '#16a34a' : '#dc2626') : '#94a3b8'}">${r.e ? sstNum(pts, 2) : '—'}</div><div class="text-xs text-muted">puntos</div></div>
    </div>
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">${btn('cumple')}${btn('no_cumple')}${btn('no_aplica')}
      ${edita && r.e ? `<button class="btn btn-ghost btn-sm" onclick="sstCalificar('${it.cod}','')" title="Quitar calificación">↺</button>` : ''}
      ${edita && r.e === 'no_cumple' ? `<button class="btn btn-ghost btn-sm" onclick="sstNuevaAccion('${it.cod}')">🛠 Acción de mejora</button>` : ''}
    </div>
    ${r.e === 'no_aplica' ? `<div class="mt-2"><label class="form-label text-xs">Justificación de «No aplica» *</label>
      <textarea class="form-textarea sst-just" rows="2" ${edita ? '' : 'disabled'} onchange="sstTexto('${it.cod}','just',this.value)" placeholder="Por qué no aplica a la empresa (p. ej. empresa de menos de 50 trabajadores con riesgo I a III, o no maneja sustancias cancerígenas)">${sstEsc(r.just || '')}</textarea></div>` : ''}
    <div style="display:grid;grid-template-columns:1fr auto;gap:8px;margin-top:8px;align-items:start">
      <textarea class="form-textarea" rows="1" ${edita ? '' : 'disabled'} onchange="sstTexto('${it.cod}','obs',this.value)" placeholder="Observaciones / hallazgos">${sstEsc(r.obs || '')}</textarea>
      <div>${edita ? `<label class="btn btn-ghost btn-sm" id="sst-fb-${sstDom(it.cod)}" style="cursor:pointer"><span>📎 Evidencias</span>
        <input type="file" multiple style="display:none" onchange="sstSubirEvidencias('${it.cod}', this)"></label>` : ''}</div>
    </div>
    ${evid.length ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">${evid.map(f => `
      <span class="badge badge-grey" style="display:inline-flex;gap:6px;align-items:center">
        <a href="javascript:void(0)" onclick="sstVerEvidencia('${it.cod}','${sstEsc(f.id)}')" title="${sstEsc(f.por || '')} · ${sstEsc((f.fecha || '').slice(0, 10))}">📄 ${sstEsc(f.nombre)}</a>
        ${edita ? `<a href="javascript:void(0)" onclick="sstQuitarEvidencia('${it.cod}','${sstEsc(f.id)}')" title="Quitar" style="color:#dc2626">✕</a>` : ''}</span>`).join('')}</div>` : ''}
  </div>`;
}
function sstToggle(n) { SST.abiertos.has(n) ? SST.abiertos.delete(n) : SST.abiertos.add(n); sstPintarTab(); }
function sstExpandir(si) { if (si) SST_ESTANDARES.forEach(e => SST.abiertos.add(e.n)); else SST.abiertos.clear(); sstPintarTab(); }
function sstFiltrar(q) {
  const t = String(q || '').toLowerCase().trim();
  if (t && SST.abiertos.size < SST_ESTANDARES.length) { sstExpandir(true); }
  document.querySelectorAll('.sst-item').forEach(x => { x.style.display = !t || x.dataset.txt.includes(t) ? '' : 'none'; });
}
function sstFiltrarEstado(e) {
  if (e && SST.abiertos.size < SST_ESTANDARES.length) sstExpandir(true);
  document.querySelectorAll('.sst-item').forEach(x => {
    const ok = !e || (e === 'sin_evidencia' ? x.dataset.ev === '0' : x.dataset.e === e);
    x.style.display = ok ? '' : 'none';
  });
}
window.sstToggle = sstToggle; window.sstExpandir = sstExpandir; window.sstFiltrar = sstFiltrar; window.sstFiltrarEstado = sstFiltrarEstado;

function sstResp(ev, cod) { ev.respuestas = ev.respuestas || {}; return (ev.respuestas[cod] = ev.respuestas[cod] || {}); }
function sstCalificar(cod, e) {
  const ev = sstEval(); if (!ev || !sstPuedeEditar() || ev.estado === 'cerrada') return;
  const r = sstResp(ev, cod);
  r.e = e || ''; r.por = SC.user?.name || ''; r.fecha = new Date().toISOString();
  sstGuardar(ev);
  renderSST();   // refresca puntaje, gráficas y el ítem
}
function sstTexto(cod, campo, v) {
  const ev = sstEval(); if (!ev || !sstPuedeEditar() || ev.estado === 'cerrada') return;
  sstResp(ev, cod)[campo] = String(v || '').trim();
  sstGuardar(ev);
  if (campo === 'just') renderSST();
}
function sstDato(campo, v) {
  const ev = sstEval(); if (!ev || !sstPuedeEditar() || ev.estado === 'cerrada') return;
  ev[campo] = v; sstGuardar(ev);
  if (campo === 'trabajadores' || campo === 'claseRiesgo') renderSST();
}
window.sstCalificar = sstCalificar; window.sstTexto = sstTexto; window.sstDato = sstDato;

async function sstSubirEvidencias(cod, input) {
  const ev = sstEval(); if (!ev || !sstPuedeEditar() || ev.estado === 'cerrada') return;
  const files = Array.from(input?.files || []); if (input) input.value = '';
  const grandes = files.filter(f => f.size > SST_MAX_BYTES);
  if (grandes.length) showNotif(`⛔ Superan 10 MB y no se subirán: ${grandes.map(f => f.name).join(', ')}`, 'error');
  const validos = files.filter(f => f.size > 0 && f.size <= SST_MAX_BYTES);
  if (!validos.length) return;
  const etq = document.querySelector('#sst-fb-' + sstDom(cod) + ' span');
  const r = sstResp(ev, cod); r.evidencias = r.evidencias || [];
  let ok = 0;
  for (let i = 0; i < validos.length; i++) {
    const f = validos[i];
    if (etq) etq.textContent = `⏳ ${i + 1}/${validos.length}`;
    try {
      const ruta = `sst/${sigNombreSeguro(ev.id)}/${cod}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${sigNombreSeguro(f.name)}`;
      await sigSubir(ruta, f);
      r.evidencias.push({ id: 'ev' + Date.now() + i, nombre: f.name, ruta, tamano: f.size, por: SC.user?.name || '', fecha: new Date().toISOString() });
      ok++;
    } catch (e) { showNotif(`⚠️ ${f.name}: ${e.message}`, 'error'); }
  }
  if (ok) { await sstGuardar(ev, true); showNotif(`📎 ${ok} evidencia(s) cargada(s) al ítem ${cod}`); }
  renderSST();
}
function sstVerEvidencia(cod, id) { const f = sstEval()?.respuestas?.[cod]?.evidencias?.find(x => x.id === id); if (f) sigAbrir(f.ruta); }
async function sstQuitarEvidencia(cod, id) {
  const ev = sstEval(); const r = ev?.respuestas?.[cod];
  const f = r?.evidencias?.find(x => x.id === id);
  if (!f || !sstPuedeEditar() || !confirm(`¿Quitar la evidencia "${f.nombre}"?`)) return;
  try { await sigBorrar(f.ruta); } catch (e) { showNotif('No se pudo borrar el archivo: ' + e.message, 'error'); return; }
  r.evidencias = r.evidencias.filter(x => x.id !== id);
  await sstGuardar(ev, true);
  renderSST();
}
window.sstSubirEvidencias = sstSubirEvidencias; window.sstVerEvidencia = sstVerEvidencia; window.sstQuitarEvidencia = sstQuitarEvidencia;

// ─── Nueva evaluación, empresa, año, cierre ─────────────────────
function sstCambiarEmpresa(id) {
  SST.empresa = id; try { localStorage.setItem('sc_sst_empresa', id); } catch (e) {}
  SST.actual = sstEvalsEmpresa()[0]?.id || null; renderSST();
}
function sstCambiarEval(id) { SST.actual = id; renderSST(); }
async function sstNuevaEvaluacion(anioDado) {
  if (!sstPuedeEditar()) return;
  const usados = new Set(sstEvalsEmpresa().map(e => e.anio));
  let anio = new Date().getFullYear();
  if (anioDado) anio = Number(anioDado);
  else {
    const txt = prompt('Año de la autoevaluación', String(usados.has(anio) ? anio + 1 : anio));
    if (txt === null) return;
    anio = parseInt(txt, 10);
  }
  if (!(anio >= 2019 && anio <= 2100)) { showNotif('Escribe un año válido', 'error'); return; }
  if (usados.has(anio)) { showNotif(`Ya existe la autoevaluación ${anio} de esta empresa`, 'error'); return; }
  // Punto de partida: la del año anterior (calificaciones y justificaciones, sin evidencias)
  const previa = sstEvalsEmpresa().find(e => e.anio < anio);
  const copiar = !!previa && confirm(`¿Partir de la autoevaluación ${previa.anio}? Se copian las calificaciones y justificaciones (no las evidencias) para revisarlas.`);
  const activos = (SC.empleados || []).filter(e => e.empresaId === SST.empresa && (e.status || 'activo') === 'activo').length;
  const ev = { id: `sst-${SST.empresa}-${anio}`, empresaId: SST.empresa, anio, fecha: sstHoy(),
    responsable: previa?.responsable || '', trabajadores: previa?.trabajadores || activos || '',
    claseRiesgo: previa?.claseRiesgo || '', estado: 'en_curso',
    respuestas: copiar ? Object.fromEntries(Object.entries(previa.respuestas || {}).map(([k, r]) => [k, { e: r.e || '', just: r.just || '', obs: '' }])) : {},
    acciones: copiar ? (previa.acciones || []).filter(a => a.estado !== 'cerrada').map((a, i) => ({ ...a, id: 'ac' + Date.now() + i, origen: previa.anio })) : [],
    resumen: {} };
  const r = await sstGuardar(ev, true);
  if (r === null) return;
  SST.evals.push(ev); SST.actual = ev.id; SST.tab = 'evaluacion';
  showNotif(`📋 Autoevaluación ${anio} creada`);
  renderSST();
}
async function sstCerrar(cerrar) {
  const ev = sstEval(); if (!ev || !sstPuedeEditar()) return;
  if (cerrar) {
    const c = sstCalcular(ev);
    if (c.calificados < 60 && !confirm(`Faltan ${60 - c.calificados} ítems por calificar. Al cerrar cuentan como 0. ¿Cerrar de todos modos?`)) return;
    if (c.sinJust && !confirm(`${c.sinJust} ítem(s) «No aplica» no tienen justificación y no suman. ¿Cerrar de todos modos?`)) return;
  }
  ev.estado = cerrar ? 'cerrada' : 'en_curso';
  await sstGuardar(ev, true);
  showNotif(cerrar ? '🔒 Autoevaluación cerrada' : '🔓 Autoevaluación reabierta');
  renderSST();
}
window.sstCambiarEmpresa = sstCambiarEmpresa; window.sstCambiarEval = sstCambiarEval;
window.sstNuevaEvaluacion = sstNuevaEvaluacion; window.sstCerrar = sstCerrar;

// ─── Plan de mejoramiento (art. 28) ─────────────────────────────
const SST_ACC_ESTADOS = { abierta: ['Abierta', '#1d4ed8'], en_curso: ['En ejecución', '#f59e0b'], cerrada: ['Cerrada', '#16a34a'] };
function sstHtmlPlan(ev) {
  const edita = sstPuedeEditar();
  const hoy = sstHoy();
  const c = sstCalcular(ev);
  const sinAccion = SST_ITEMS.filter(it => ev.respuestas?.[it.cod]?.e === 'no_cumple' && !(ev.acciones || []).some(a => a.item === it.cod));
  const acc = (ev.acciones || []).slice().sort((a, b) => (a.estado === 'cerrada') - (b.estado === 'cerrada') || String(a.fechaLimite || '9').localeCompare(String(b.fechaLimite || '9')));
  const plazo = { critico: 'reporte de avances a la ARL a más tardar 3 meses después de la autoevaluación', moderado: 'reporte de avances a la ARL a más tardar 6 meses después de la autoevaluación', aceptable: 'incluir las mejoras en el plan anual de trabajo' }[c.rango.k];
  return `
    <div class="glass-card p-4 mb-3" style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;justify-content:space-between">
      <div class="text-sm" style="flex:1;min-width:260px">Resultado <b style="color:${c.rango.c}">${sstEsc(c.rango.t)}</b> (${sstNum(c.total, 2)} %): ${sstEsc(plazo)}.
        El plan debe tener actividades concretas, responsables, plazos, recursos y soportes de efectividad.</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap">
        ${edita && sinAccion.length ? `<button class="btn btn-ghost btn-sm" onclick="sstGenerarAcciones()">⚡ Crear acciones para ${sinAccion.length} ítem(s) que no cumplen</button>` : ''}
        ${edita ? `<button class="btn btn-primary btn-sm" onclick="sstNuevaAccion('')">+ Nueva acción</button>` : ''}
      </div>
    </div>
    ${acc.length ? `<div class="glass-card" style="overflow-x:auto"><table class="data-table" style="font-size:12px">
      <thead><tr><th>Ítem</th><th>Actividad</th><th>Responsable</th><th>Recursos</th><th>Fecha límite</th><th>Avance</th><th>Estado</th>${edita ? '<th></th>' : ''}</tr></thead>
      <tbody>${acc.map(a => { const [et, ec] = SST_ACC_ESTADOS[a.estado] || SST_ACC_ESTADOS.abierta;
        const vencida = a.estado !== 'cerrada' && a.fechaLimite && a.fechaLimite < hoy;
        return `<tr class="sst-acc">
          <td><b>${sstEsc(a.item || '—')}</b>${a.origen ? `<div class="text-xs text-muted">viene de ${sstEsc(a.origen)}</div>` : ''}</td>
          <td style="max-width:340px">${sstEsc(a.descripcion)}${a.soporte ? `<div class="text-xs text-muted">Soporte: ${sstEsc(a.soporte)}</div>` : ''}</td>
          <td>${sstEsc(a.responsable || '—')}</td><td>${sstEsc(a.recursos || '—')}</td>
          <td style="white-space:nowrap;${vencida ? 'color:#dc2626;font-weight:700' : ''}">${sstEsc(a.fechaLimite || '—')}${vencida ? ' ⚠️' : ''}</td>
          <td style="min-width:90px">${VZ.progress(Number(a.avance) || 0)}<div class="text-xs text-muted">${Number(a.avance) || 0} %</div></td>
          <td><span class="badge" style="background:${ec}1a;color:${ec}">${et}</span></td>
          ${edita ? `<td style="white-space:nowrap"><button class="btn btn-ghost btn-sm" onclick="sstEditarAccion('${sstEsc(a.id)}')">✏️</button>
            <button class="btn btn-ghost btn-sm" onclick="sstBorrarAccion('${sstEsc(a.id)}')">🗑</button></td>` : ''}
        </tr>`; }).join('')}</tbody></table></div>`
      : VZ.empty(c.noCumple ? 'Aún no hay acciones de mejora. Crea una por cada ítem que no cumple.' : 'Sin acciones de mejora registradas.')}`;
}
function sstModal(titulo, html) {
  let m = document.getElementById('modal-sst');
  if (!m) {
    m = document.createElement('div'); m.className = 'modal-overlay'; m.id = 'modal-sst';
    m.innerHTML = `<div class="modal" style="max-width:640px"><div class="modal-header"><div class="modal-title" id="sst-modal-titulo"></div>
      <button class="modal-close" onclick="closeModal('modal-sst')">✕</button></div><div class="modal-body" id="sst-modal-body"></div></div>`;
    document.body.appendChild(m);
  }
  document.getElementById('sst-modal-titulo').textContent = titulo;
  document.getElementById('sst-modal-body').innerHTML = html;
  openModal('modal-sst');
}
function sstNuevaAccion(cod) { sstFormAccion({ item: cod, estado: 'abierta', avance: 0 }); }
function sstEditarAccion(id) { const a = (sstEval()?.acciones || []).find(x => x.id === id); if (a) sstFormAccion(a); }
function sstFormAccion(a) {
  if (!sstPuedeEditar()) return;
  const ops = SST_ITEMS.map(it => `<option value="${it.cod}" ${it.cod === a.item ? 'selected' : ''}>${it.cod} · ${sstEsc(it.txt.slice(0, 80))}</option>`).join('');
  sstModal(a.id ? '✏️ Editar acción de mejora' : '🛠 Nueva acción de mejora', `
    <input type="hidden" id="sa-id" value="${sstEsc(a.id || '')}">
    <div class="form-group"><label class="form-label">Ítem del estándar</label><select class="form-select" id="sa-item"><option value="">— General —</option>${ops}</select></div>
    <div class="form-group"><label class="form-label">Actividad *</label><textarea class="form-textarea" id="sa-desc" rows="3" placeholder="¿Qué se hará para cerrar la brecha?">${sstEsc(a.descripcion || '')}</textarea></div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
      <div class="form-group"><label class="form-label">Responsable *</label><input class="form-input" id="sa-resp" value="${sstEsc(a.responsable || '')}"></div>
      <div class="form-group"><label class="form-label">Fecha límite *</label><input type="date" class="form-input" id="sa-fecha" value="${sstEsc(a.fechaLimite || '')}"></div>
      <div class="form-group"><label class="form-label">Recursos</label><input class="form-input" id="sa-rec" value="${sstEsc(a.recursos || '')}" placeholder="Humanos, técnicos, financieros"></div>
      <div class="form-group"><label class="form-label">Estado</label><select class="form-select" id="sa-estado">
        ${Object.entries(SST_ACC_ESTADOS).map(([k, [t]]) => `<option value="${k}" ${k === (a.estado || 'abierta') ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      <div class="form-group"><label class="form-label">Avance (%)</label><input type="number" min="0" max="100" step="5" class="form-input" id="sa-avance" value="${Number(a.avance) || 0}"></div>
      <div class="form-group"><label class="form-label">Soporte de efectividad</label><input class="form-input" id="sa-soporte" value="${sstEsc(a.soporte || '')}" placeholder="Evidencia que demuestra el cierre"></div>
    </div>
    <div style="display:flex;justify-content:flex-end;gap:8px"><button class="btn btn-ghost" onclick="closeModal('modal-sst')">Cancelar</button>
      <button class="btn btn-primary" onclick="sstGuardarAccion()">Guardar</button></div>`);
}
async function sstGuardarAccion() {
  const ev = sstEval(); if (!ev || !sstPuedeEditar()) return;
  const v = id => document.getElementById(id)?.value.trim() || '';
  const desc = v('sa-desc'), resp = v('sa-resp'), fecha = v('sa-fecha');
  if (!desc || !resp || !fecha) { showNotif('Completa la actividad, el responsable y la fecha límite', 'error'); return; }
  const id = v('sa-id');
  const datos = { item: v('sa-item'), descripcion: desc, responsable: resp, fechaLimite: fecha, recursos: v('sa-rec'),
    estado: v('sa-estado') || 'abierta', avance: Math.max(0, Math.min(100, Number(v('sa-avance')) || 0)), soporte: v('sa-soporte') };
  if (datos.estado === 'cerrada') datos.avance = 100;
  ev.acciones = ev.acciones || [];
  const previa = id ? ev.acciones.find(a => a.id === id) : null;
  if (previa) Object.assign(previa, datos, { actualizada: new Date().toISOString() });
  else ev.acciones.push({ id: 'ac' + Date.now(), ...datos, creadaPor: SC.user?.name || '', creada: new Date().toISOString() });
  await sstGuardar(ev, true);
  closeModal('modal-sst');
  showNotif('🛠 Plan de mejoramiento actualizado');
  SST.tab = 'plan'; renderSST();
}
async function sstBorrarAccion(id) {
  const ev = sstEval(); if (!ev || !sstPuedeEditar() || !confirm('¿Eliminar esta acción del plan?')) return;
  ev.acciones = (ev.acciones || []).filter(a => a.id !== id);
  await sstGuardar(ev, true); renderSST();
}
async function sstGenerarAcciones() {
  const ev = sstEval(); if (!ev || !sstPuedeEditar()) return;
  const sin = SST_ITEMS.filter(it => ev.respuestas?.[it.cod]?.e === 'no_cumple' && !(ev.acciones || []).some(a => a.item === it.cod));
  if (!sin.length) return;
  // Plazo sugerido: el del reporte de avances a la ARL según el resultado
  const meses = sstCalcular(ev).rango.k === 'critico' ? 3 : 6;
  const lim = new Date(); lim.setMonth(lim.getMonth() + meses);
  ev.acciones = ev.acciones || [];
  sin.forEach((it, i) => ev.acciones.push({ id: 'ac' + Date.now() + i, item: it.cod, descripcion: `Cerrar la brecha del ítem ${it.cod}: ${it.crit}`,
    responsable: ev.responsable || '', fechaLimite: lim.toISOString().slice(0, 10), recursos: '', estado: 'abierta', avance: 0,
    creadaPor: SC.user?.name || '', creada: new Date().toISOString() }));
  await sstGuardar(ev, true);
  showNotif(`🛠 ${sin.length} acciones creadas. Revisa responsables, recursos y fechas.`);
  SST.tab = 'plan'; renderSST();
}
window.sstNuevaAccion = sstNuevaAccion; window.sstEditarAccion = sstEditarAccion; window.sstGuardarAccion = sstGuardarAccion;
window.sstBorrarAccion = sstBorrarAccion; window.sstGenerarAcciones = sstGenerarAcciones;

// ─── Histórico ──────────────────────────────────────────────────
function sstHtmlHistorico() {
  const evs = sstEvalsEmpresa().slice().sort((a, b) => a.anio - b.anio);
  if (!evs.length) return VZ.empty('Sin autoevaluaciones.');
  const filas = evs.map(e => ({ e, c: sstCalcular(e) }));
  return `<div class="glass-card p-4 mb-3">
      <div style="font-weight:700;font-size:13px;margin-bottom:8px">Calificación por año</div>
      ${VZ.columns(filas.map(f => String(f.e.anio)), [{ name: 'Calificación', values: filas.map(f => f.c.total), color: 'navy' }], { unit: ' %' })}
    </div>
    <div class="glass-card" style="overflow-x:auto"><table class="data-table" style="font-size:12px">
      <thead><tr><th>Año</th><th>Calificación</th><th>Resultado</th>${SST_ESTANDARES.map(es => `<th title="${sstEsc(es.nombre)}">${es.n}</th>`).join('')}<th>Acciones abiertas</th><th>Estado</th></tr></thead>
      <tbody>${filas.slice().reverse().map(({ e, c }) => `<tr style="cursor:pointer" onclick="sstCambiarEval('${sstEsc(e.id)}')">
        <td><b>${e.anio}</b></td><td>${sstNum(c.total, 2)} %</td><td><span style="color:${c.rango.c};font-weight:700">${sstEsc(c.rango.t)}</span></td>
        ${SST_ESTANDARES.map(es => `<td>${sstNum(c.porEstandar[es.n].obt, 2)}/${es.peso}</td>`).join('')}
        <td>${(e.acciones || []).filter(a => a.estado !== 'cerrada').length}</td><td>${e.estado === 'cerrada' ? 'Cerrada' : 'En curso'}</td></tr>`).join('')}</tbody></table></div>`;
}

// ─── Exportar a Excel (formato tabla de valores, art. 27) ───────
function sstLibroExcel(ev) {
  const c = sstCalcular(ev);
  const emp = (SC.empresas || []).find(e => e.id === ev.empresaId);
  const tabla = [['ESTÁNDARES MÍNIMOS SG-SST — TABLA DE VALORES Y CALIFICACIÓN (Resolución 0312 de 2019, art. 27)'],
    ['Empresa', emp?.name || ev.empresaId, 'NIT', emp?.nit || ''], ['Año', ev.anio, 'Fecha', ev.fecha],
    ['Responsable del SG-SST', ev.responsable, 'Trabajadores', ev.trabajadores, 'Clase de riesgo', ev.claseRiesgo], [],
    ['Ciclo', 'Estándar', 'Peso del estándar (%)', 'Código', 'Ítem del estándar', 'Valor del ítem', 'Cumple totalmente', 'No cumple', 'No aplica', 'Justificación no aplica', 'Calificación', 'Observaciones', 'Evidencias']];
  SST_ESTANDARES.forEach(es => es.grupos.forEach(g => g.items.forEach(([cod, txt, val]) => {
    const r = ev.respuestas?.[cod] || {}; const it = SST_ITEMS.find(i => i.cod === cod);
    tabla.push([es.ciclo, `${es.n}. ${es.nombre}`, es.peso, cod, txt, val,
      r.e === 'cumple' ? val : '', r.e === 'no_cumple' ? 0 : '', r.e === 'no_aplica' ? (String(r.just || '').trim() ? val : 0) : '',
      r.just || '', sstPuntaje(it, r), r.obs || '', (r.evidencias || []).map(f => f.nombre).join('; ')]);
  })));
  tabla.push([], ['', '', '', '', 'TOTAL', 100, '', '', '', '', c.total], ['', '', '', '', 'RESULTADO', '', '', '', '', '', c.rango.t]);
  const res = [['Resumen de la autoevaluación'], [], ['Calificación', c.total], ['Resultado', c.rango.t], ['Ítems calificados', `${c.calificados}/60`], [],
    ['Ciclo', 'Obtenido', 'Máximo'], ...SST_CICLOS.map(cl => [cl, c.porCiclo[cl].obt, c.porCiclo[cl].max]), [],
    ['Estándar', 'Obtenido', 'Peso'], ...SST_ESTANDARES.map(es => [`${es.n}. ${es.nombre}`, c.porEstandar[es.n].obt, es.peso]), [],
    ['Qué exige este resultado (art. 28)'], ...c.rango.acciones.map(a => [a])];
  const plan = [['Ítem', 'Actividad', 'Responsable', 'Recursos', 'Fecha límite', 'Avance (%)', 'Estado', 'Soporte de efectividad']];
  (ev.acciones || []).forEach(a => plan.push([a.item || '', a.descripcion, a.responsable || '', a.recursos || '', a.fechaLimite || '', Number(a.avance) || 0, (SST_ACC_ESTADOS[a.estado] || SST_ACC_ESTADOS.abierta)[0], a.soporte || '']));
  return { tabla, res, plan, nombre: `Estandares_minimos_SG-SST_${(emp?.name || ev.empresaId).replace(/[^\w]+/g, '_')}_${ev.anio}.xlsx` };
}
function sstExportarExcel() {
  const ev = sstEval(); if (!ev) return;
  if (typeof XLSX === 'undefined') { showNotif('No se pudo cargar el generador de Excel', 'error'); return; }
  const { tabla, res, plan, nombre } = sstLibroExcel(ev);
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(tabla);
  ws['!cols'] = [10, 30, 10, 8, 60, 8, 10, 10, 10, 30, 10, 30, 30].map(w => ({ wch: w }));
  XLSX.utils.book_append_sheet(wb, ws, 'Tabla de valores');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(res), 'Resumen');
  const wp = XLSX.utils.aoa_to_sheet(plan); wp['!cols'] = [8, 60, 24, 24, 12, 10, 12, 30].map(w => ({ wch: w }));
  XLSX.utils.book_append_sheet(wb, wp, 'Plan de mejoramiento');
  XLSX.writeFile(wb, nombre);
}
window.sstExportarExcel = sstExportarExcel; window.sstLibroExcel = sstLibroExcel;
