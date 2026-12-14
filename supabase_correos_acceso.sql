-- ═══════════════════════════════════════════════════════════════
-- SPECIAL RRHH — Avisos de cargue a Gerencia, correo corporativo
-- en la ficha y acceso por cédula / correo personal / corporativo
--
-- 1. Cada vez que alguien carga un archivo en PESV, SIG o HSEQ se
--    envía un correo al Gerente General y al CEO (fn_correos_gerencia).
-- 2. empleados.correo_corporativo (opcional), sincronizado con
--    perfiles.correo_corporativo.
-- 3. Resolución del usuario de ingreso: cédula, correo personal o
--    correo corporativo (este último solo para líderes). Lo usa la
--    Edge Function acceso-login con service_role; no es pública.
-- ═══════════════════════════════════════════════════════════════

-- ─── 1. Aviso a Gerencia por cada cargue ─────────────────────────
-- Detecta archivos NUEVOS comparando la fila anterior con la nueva:
--   · columnas archivo_ruta / archivo_url (sig_documentos, gd_versiones,
--     pesv_sisi, hseq_documentos, hseq_certificaciones)
--   · objetos {nombre, ruta} en cualquier jsonb (evidencias del PESV,
--     soportes de pruebas, equipos, capacitaciones, mediciones de KPI)
-- Argumentos del trigger: módulo, sección y, opcional, la única
-- columna que se revisa (capacitaciones → pesv_soportes).
create or replace function public.fn_aviso_carga_gerencia()
  returns trigger language plpgsql security definer set search_path = public as
$$
declare
  r jsonb := to_jsonb(new);
  o jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{}'::jsonb end;
  rr jsonb; oo jsonb;
  nuevos text[]; para text[]; quien text; det text; asunto text; cuerpo text;
  v_mod text := coalesce(tg_argv[0], 'SIG');
  v_sec text := coalesce(tg_argv[1], '');
begin
  -- Cargues del sistema (scripts, pg_cron) no avisan
  if auth.uid() is null then return new; end if;

  rr := case when tg_nargs > 2 then jsonb_build_object('c', r -> tg_argv[2]) else r end;
  oo := case when tg_nargs > 2 then jsonb_build_object('c', o -> tg_argv[2]) else o end;

  select coalesce(array_agg(distinct x), '{}') into nuevos from (
    select coalesce(nullif(f ->> 'nombre', ''), regexp_replace(f ->> 'ruta', '^.*/', '')) x
      from jsonb_path_query(rr, 'strict $.** ? (exists (@.ruta))') f
     where coalesce(f ->> 'ruta', '') <> ''
       and not exists (select 1 from jsonb_path_query(oo, 'strict $.** ? (exists (@.ruta))') g
                        where g ->> 'ruta' = f ->> 'ruta')
    union all
    select coalesce(nullif(r ->> 'archivo_nombre', ''),
                    regexp_replace(coalesce(nullif(r ->> 'archivo_ruta', ''), r ->> 'archivo_url'), '^.*/', ''))
     where tg_nargs <= 2
       and coalesce(nullif(r ->> 'archivo_ruta', ''), r ->> 'archivo_url', '') <> ''
       and coalesce(nullif(r ->> 'archivo_ruta', ''), r ->> 'archivo_url')
           is distinct from coalesce(nullif(o ->> 'archivo_ruta', ''), o ->> 'archivo_url')
  ) s where coalesce(x, '') <> '';

  if coalesce(array_length(nuevos, 1), 0) = 0 then return new; end if;
  para := public.fn_correos_gerencia();
  if coalesce(array_length(para, 1), 0) = 0 then return new; end if;

  quien := coalesce((select nullif(nombre, '') from public.perfiles where user_id = auth.uid()), 'Un usuario');
  if tg_table_name = 'gd_versiones' then
    select codigo || ' · ' || nombre || ' (v' || coalesce(r ->> 'numero', '?') || ')' into det
      from public.gd_documentos where id = r ->> 'doc_id';
  elsif tg_table_name = 'pesv_evaluaciones' then
    det := 'Autoevaluación PESV ' || coalesce(r ->> 'anio', '');
  end if;
  det := coalesce(det, nullif(r ->> 'titulo', ''), nullif(r ->> 'nombre', ''), nullif(r ->> 'tema', ''),
                  nullif(r ->> 'persona', ''), nullif(r ->> 'codigo', ''), r ->> 'id', '');

  asunto := left('📎 ' || v_mod || ': ' || quien || ' cargó '
                 || case when array_length(nuevos, 1) = 1 then 'un archivo' else array_length(nuevos, 1) || ' archivos' end
                 || case when det <> '' then ' · ' || det else '' end, 200);
  cuerpo := '<p style="font-size:15px"><b>' || public.fn_html(quien) || '</b> cargó '
         || array_length(nuevos, 1) || ' archivo(s) en <b>' || public.fn_html(v_mod)
         || case when v_sec <> '' then ' · ' || public.fn_html(v_sec) else '' end || '</b>.</p>'
         || case when det <> '' then '<p><b>Registro:</b> ' || public.fn_html(det) || '</p>' else '' end
         || '<ul>' || (select string_agg('<li>' || public.fn_html(x) || '</li>', '') from unnest(nuevos[1:20]) x)
         || case when array_length(nuevos, 1) > 20 then '<li>… y ' || (array_length(nuevos, 1) - 20) || ' más</li>' else '' end
         || '</ul><p style="color:#64748b;font-size:13px">Lo encuentras en la intranet, en <b>'
         || public.fn_html(v_mod) || '</b>.</p>';

  perform public.fn_correo_encolar(para, asunto, '📎 Nuevo cargue en ' || v_mod, cuerpo, 'carga_' || tg_table_name);
  return new;
exception when others then
  return new;   -- un aviso que falla nunca bloquea el cargue
end $$;

do $$
declare t record;
begin
  for t in select * from (values
      ('pesv_evaluaciones',    'PESV · Seguridad Vial', 'Evidencias',             null),
      ('pesv_sisi',            'PESV · Seguridad Vial', 'SISI-PESV',              null),
      ('pesv_pruebas',         'PESV · Seguridad Vial', 'Pruebas',                null),
      ('pesv_equipos',         'PESV · Seguridad Vial', 'Equipos y calibración',  null),
      ('capacitaciones',       'PESV · Seguridad Vial', 'Capacitaciones',         'pesv_soportes'),
      ('sig_documentos',       'SIG',                   'Documentos por área',    null),
      ('sig_kpis',             'SIG',                   'KPI',                    null),
      ('gd_versiones',         'SIG',                   'Gestión documental',     null),
      ('hseq_documentos',      'HSEQ',                  'Documentos',             null),
      ('hseq_certificaciones', 'HSEQ',                  'Certificaciones',        null)
    ) v(tabla, modulo, seccion, col)
  loop
    if to_regclass('public.' || t.tabla) is null then continue; end if;
    execute format('drop trigger if exists trg_aviso_carga_gerencia on public.%I', t.tabla);
    execute format('create trigger trg_aviso_carga_gerencia after insert or update on public.%I
                    for each row execute function public.fn_aviso_carga_gerencia(%L, %L%s)',
                   t.tabla, t.modulo, t.seccion, case when t.col is null then '' else format(', %L', t.col) end);
  end loop;
end $$;

-- ─── 2. Correo corporativo en la ficha ───────────────────────────
alter table public.empleados add column if not exists correo_corporativo text;

-- Ficha → perfil (solo si es un correo corporativo válido)
create or replace function public.fn_emp_correo_corp_a_perfil()
  returns trigger language plpgsql security definer set search_path = public as
$$
declare c text := nullif(lower(trim(coalesce(new.correo_corporativo, ''))), '');
begin
  if c is not null and not public.fn_correo_corporativo_valido(c) then
    raise exception 'El correo corporativo debe ser del dominio de la empresa (no gmail, hotmail, etc.)';
  end if;
  new.correo_corporativo := c;
  if tg_op = 'UPDATE' and new.correo_corporativo is not distinct from old.correo_corporativo then return new; end if;
  -- Marca para que el trigger de perfiles no devuelva el cambio a esta fila
  perform set_config('sc.sync_corp', '1', true);
  update public.perfiles
     set correo_corporativo = c, correo_corporativo_at = case when c is null then null else now() end
   where emp_id = new.id and correo_corporativo is distinct from c;
  perform set_config('sc.sync_corp', '', true);
  return new;
end $$;
drop trigger if exists trg_emp_correo_corp on public.empleados;
create trigger trg_emp_correo_corp before insert or update of correo_corporativo on public.empleados
  for each row execute function public.fn_emp_correo_corp_a_perfil();

-- Perfil → ficha (cuando el líder lo registra desde Líderes de área)
create or replace function public.fn_perfil_correo_corp_a_emp()
  returns trigger language plpgsql security definer set search_path = public as
$$
declare c text := nullif(lower(trim(coalesce(new.correo_corporativo, ''))), '');
begin
  if coalesce(current_setting('sc.sync_corp', true), '') = '1' then return new; end if;
  if new.emp_id is not null and new.correo_corporativo is distinct from old.correo_corporativo then
    update public.empleados set correo_corporativo = c
     where id = new.emp_id and correo_corporativo is distinct from c;
  end if;
  return new;
end $$;
drop trigger if exists trg_perfil_correo_corp on public.perfiles;
create trigger trg_perfil_correo_corp after update of correo_corporativo on public.perfiles
  for each row execute function public.fn_perfil_correo_corp_a_emp();

-- Traer a la ficha los que ya están registrados en el perfil
update public.empleados e set correo_corporativo = lower(trim(p.correo_corporativo))
  from public.perfiles p
 where p.emp_id = e.id and coalesce(trim(p.correo_corporativo), '') like '%_@_%'
   and e.correo_corporativo is null
   and public.fn_correo_corporativo_valido(p.correo_corporativo);

-- ─── 3. Usuario de ingreso ──────────────────────────────────────
-- Devuelve los correos de cuenta (auth.users) con los que se intenta
-- el ingreso. Nunca se expone al navegador: solo service_role.
create or replace function public.fn_login_correos(p_usuario text)
  returns text[] language plpgsql stable security definer set search_path = public, auth as
$$
declare
  t   text := lower(trim(coalesce(p_usuario, '')));
  ced text;
  res text[] := '{}';
begin
  if t = '' then return res; end if;
  if position('@' in t) > 0 then
    -- a) Es el correo de la cuenta
    res := res || array(select lower(u.email::text) from auth.users u where lower(u.email::text) = t);
    -- b) Correo personal registrado en la ficha
    res := res || array(
      select lower(u.email::text) from public.empleados e
        join public.perfiles p on p.emp_id = e.id
        join auth.users u on u.id = p.user_id
       where lower(trim(e.email)) = t and p.activo is not false);
    -- c) Correo corporativo: solo líderes y roles administrativos
    res := res || array(
      select lower(u.email::text) from public.perfiles p
        join auth.users u on u.id = p.user_id
        left join public.empleados e on e.id = p.emp_id
       where p.rol <> 'empleado' and p.activo is not false
         and (lower(trim(p.correo_corporativo)) = t or lower(trim(e.correo_corporativo)) = t));
  else
    -- Cédula
    ced := regexp_replace(t, '[.\s,-]', '', 'g');
    if ced = '' then return res; end if;
    res := res || array(
      select lower(u.email::text) from public.perfiles p
        join auth.users u on u.id = p.user_id
       where p.activo is not false
         and (regexp_replace(coalesce(p.cedula, ''), '[.\s,-]', '', 'g') = ced
              or p.emp_id in (select e.id from public.empleados e
                               where regexp_replace(coalesce(e.cedula, ''), '[.\s,-]', '', 'g') = ced)));
    res := res || (ced || '@empleados.specialcar.com.co');
  end if;
  return array(select distinct x from unnest(res) x where x like '%_@_%' limit 5);
end $$;
revoke all on function public.fn_login_correos(text) from public, anon, authenticated;
grant execute on function public.fn_login_correos(text) to service_role;

-- Freno a la fuerza bruta: 8 intentos fallidos por usuario en 15 min
create table if not exists public.login_intentos (
  id      bigserial primary key,
  clave   text not null,
  ok      boolean not null default false,
  creado  timestamptz not null default now()
);
create index if not exists login_intentos_clave_idx on public.login_intentos (clave, creado desc);
alter table public.login_intentos enable row level security;   -- sin políticas: solo service_role
revoke all on public.login_intentos from anon, authenticated;

create or replace function public.fn_login_intento(p_usuario text, p_ok boolean default null)
  returns integer language plpgsql security definer set search_path = public as
$$
declare k text := md5(regexp_replace(lower(trim(coalesce(p_usuario, ''))), '[.\s,-]', '', 'g'));
        n int;
begin
  if p_ok is not null then
    insert into public.login_intentos (clave, ok) values (k, p_ok);
    if p_ok then delete from public.login_intentos where clave = k and not ok; end if;
    delete from public.login_intentos where creado < now() - interval '2 days';
  end if;
  select count(*) into n from public.login_intentos
   where clave = k and not ok and creado > now() - interval '15 minutes';
  return n;
end $$;
revoke all on function public.fn_login_intento(text, boolean) from public, anon, authenticated;
grant execute on function public.fn_login_intento(text, boolean) to service_role;
