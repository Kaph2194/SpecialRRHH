// ═══════════════════════════════════════════════════════════════
// SPECIAL RRHH — EDGE FUNCTION: INGRESO A LA INTRANET
//
// El colaborador escribe su cédula, su correo personal o (solo
// líderes) su correo corporativo. Aquí se resuelve con qué cuenta
// entra (fn_login_correos, solo service_role) y se inicia la sesión.
// El navegador nunca ve el correo de la cuenta de otra persona: la
// respuesta es la sesión o un error genérico.
//
// Freno a la fuerza bruta: 8 intentos fallidos por usuario en 15 min.
//
// Desplegar:  supabase functions deploy acceso-login --no-verify-jwt
// ═══════════════════════════════════════════════════════════════

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SB_URL      = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON_KEY    = Deno.env.get('SUPABASE_ANON_KEY')!;
const MAX_FALLOS  = 8;

const ORIGENES = (Deno.env.get('ORIGENES_PERMITIDOS') ??
  'https://intranet.specialcar.com.co,http://localhost:3000,http://127.0.0.1:5500')
  .split(',').map(o => o.trim());

function cors(origen: string | null) {
  const permitido = origen && ORIGENES.includes(origen) ? origen : ORIGENES[0];
  return {
    'Access-Control-Allow-Origin': permitido,
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}
function json(body: unknown, status = 200, origen: string | null = null) {
  return new Response(JSON.stringify(body), {
    status, headers: { ...cors(origen), 'Content-Type': 'application/json' },
  });
}

const admin = createClient(SB_URL, SERVICE_KEY, { auth: { persistSession: false } });

async function intentar(correo: string, password: string, ip: string | null) {
  const res = await fetch(`${SB_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: {
      'apikey': ANON_KEY, 'Content-Type': 'application/json',
      ...(ip ? { 'X-Forwarded-For': ip } : {}),
    },
    body: JSON.stringify({ email: correo, password }),
  });
  if (!res.ok) return null;
  return await res.json();
}

Deno.serve(async (req) => {
  const origen = req.headers.get('Origin');
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(origen) });
  if (req.method !== 'POST')    return json({ error: 'Método no permitido' }, 405, origen);

  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch { /* cuerpo vacío */ }
  const usuario  = String(body.usuario ?? '').trim().slice(0, 200);
  const password = String(body.password ?? '');
  if (!usuario || !password) return json({ error: 'Ingresa tus credenciales.' }, 400, origen);

  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || null;

  // ¿Demasiados intentos fallidos?
  const { data: fallos } = await admin.rpc('fn_login_intento', { p_usuario: usuario });
  if ((fallos ?? 0) >= MAX_FALLOS) {
    return json({ error: 'Demasiados intentos fallidos. Espera 15 minutos o pide a RRHH que restablezca tu contraseña.' }, 429, origen);
  }

  const { data: correos, error } = await admin.rpc('fn_login_correos', { p_usuario: usuario });
  if (error) return json({ error: 'No se pudo validar el ingreso. Intenta de nuevo.' }, 500, origen);

  for (const correo of (correos ?? []) as string[]) {
    const sesion = await intentar(correo, password, ip);
    if (sesion?.access_token) {
      await admin.rpc('fn_login_intento', { p_usuario: usuario, p_ok: true });
      return json({
        access_token: sesion.access_token,
        refresh_token: sesion.refresh_token,
        expires_in: sesion.expires_in,
        user: sesion.user,
      }, 200, origen);
    }
  }

  await admin.rpc('fn_login_intento', { p_usuario: usuario, p_ok: false });
  return json({ error: 'Usuario o contraseña incorrectos.' }, 401, origen);
});
