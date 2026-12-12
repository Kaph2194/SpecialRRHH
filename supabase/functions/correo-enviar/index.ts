// ═══════════════════════════════════════════════════════════════
// SPECIAL RRHH — EDGE FUNCTION: ENVÍO DE CORREOS (Google Workspace)
//
// Envía lo que esté en `correo_cola`: avisos del flujo documental
// (revisar, aprobar, publicar, devolver) y el resumen de cambios de
// PESV, HSEQ y documentación que arma fn_correo_armar_resumen().
//
// La llaman:
//   · el envío programado (pg_cron cada 15 min) con la cabecera
//     x-cron-key = secreto 'correo_cron_key' del Vault
//   · la app, justo después de un paso del flujo, con la sesión del
//     usuario (solo vacía la cola; no permite escribir correos)
//
// Secretos (Supabase → Edge Functions → Secrets):
//   GMAIL_USER          cuenta que envía, p. ej. notificaciones@specialcar.com.co
//   GMAIL_APP_PASSWORD  contraseña de aplicación de esa cuenta (16 letras)
//   CORREO_REMITENTE    nombre visible (opcional, "Intranet Special Car")
//   (la clave del envío programado vive en el Vault: correo_cron_key)
//
// Desplegar: supabase functions deploy correo-enviar --no-verify-jwt
// ═══════════════════════════════════════════════════════════════

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import nodemailer from 'npm:nodemailer@6.9.16';

const SB_URL      = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON_KEY    = Deno.env.get('SUPABASE_ANON_KEY')!;
// Mientras se crea una cuenta propia de avisos, envía desde la del director de transporte
const GMAIL_USER  = (Deno.env.get('GMAIL_USER') || 'directortransporte@specialcar.com.co').trim();
const GMAIL_PASS  = (Deno.env.get('GMAIL_APP_PASSWORD') ?? '').replace(/\s+/g, '');
const REMITENTE   = Deno.env.get('CORREO_REMITENTE') ?? 'Intranet Special Car';
const CRON_KEY    = Deno.env.get('CORREO_CRON_KEY') ?? '';

const ORIGENES = (Deno.env.get('ORIGENES_PERMITIDOS') ??
  'https://intranet.specialcar.com.co,http://localhost:3000,http://127.0.0.1:5500')
  .split(',').map(o => o.trim());

function cors(origen: string | null) {
  return {
    'Access-Control-Allow-Origin': origen && ORIGENES.includes(origen) ? origen : ORIGENES[0],
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-cron-key',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}
const json = (b: unknown, s = 200, o: string | null = null) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...cors(o), 'Content-Type': 'application/json' } });

const admin = createClient(SB_URL, SERVICE_KEY, { auth: { persistSession: false } });

async function autorizado(req: Request): Promise<boolean> {
  const clave = req.headers.get('x-cron-key') ?? '';
  if (clave) {
    if (CRON_KEY && clave === CRON_KEY) return true;
    // Clave del envío programado guardada en el Vault (correo_cron_key)
    const { data } = await admin.rpc('fn_correo_clave_ok', { p_clave: clave });
    if (data === true) return true;
  }
  const auth = req.headers.get('Authorization') ?? '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!token) return false;
  const cli = createClient(SB_URL, ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false },
  });
  const { data: { user } } = await cli.auth.getUser();
  if (!user) return false;
  const { data: p } = await admin.from('perfiles').select('activo').eq('user_id', user.id).maybeSingle();
  return !!p && p.activo !== false;
}

Deno.serve(async (req) => {
  const origen = req.headers.get('Origin');
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(origen) });
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405, origen);
  if (!(await autorizado(req))) return json({ error: 'No autorizado' }, 401, origen);

  if (!GMAIL_USER || !GMAIL_PASS) {
    return json({ ok: false, motivo: 'Falta la contraseña de aplicación de ' + GMAIL_USER + ' (secreto GMAIL_APP_PASSWORD en Supabase)' }, 200, origen);
  }

  const { data: lote, error } = await admin.rpc('fn_correo_tomar', { p_n: 40 });
  if (error) return json({ ok: false, error: error.message }, 500, origen);
  if (!lote?.length) return json({ ok: true, enviados: 0, fallidos: 0 }, 200, origen);

  // Puerto 465 (SSL): Supabase bloquea el 25 y el 587
  const smtp = nodemailer.createTransport({
    host: 'smtp.gmail.com', port: 465, secure: true,
    auth: { user: GMAIL_USER, pass: GMAIL_PASS },
  });

  let enviados = 0, fallidos = 0, ultimoError = '';
  for (const c of lote) {
    try {
      await smtp.sendMail({ from: `"${REMITENTE}" <${GMAIL_USER}>`, to: c.para, subject: c.asunto, html: c.html });
      await admin.rpc('fn_correo_resultado', { p_id: c.id, p_ok: true, p_error: '' });
      enviados++;
    } catch (e) {
      ultimoError = String((e as Error)?.message ?? e);
      await admin.rpc('fn_correo_resultado', { p_id: c.id, p_ok: false, p_error: ultimoError });
      fallidos++;
      // Credenciales malas: no insistir con el resto del lote (se reintenta en la próxima vuelta)
      if (/535|Invalid login|Username and Password not accepted/i.test(ultimoError)) {
        const resto = lote.slice(lote.indexOf(c) + 1);
        for (const r of resto) await admin.rpc('fn_correo_resultado', { p_id: r.id, p_ok: false, p_error: 'No enviado: credenciales rechazadas' });
        break;
      }
    }
  }
  try { smtp.close(); } catch { /* nada */ }
  return json({ ok: fallidos === 0, enviados, fallidos, error: ultimoError || undefined }, 200, origen);
});
