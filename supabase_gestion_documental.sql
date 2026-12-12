-- ═══════════════════════════════════════════════════════════════
-- SPECIAL RRHH · GESTIÓN DOCUMENTAL DEL SIG (sgd.js)
--
-- Listado maestro de TODOS los documentos de la compañía, con sus
-- versiones y el flujo:
--   creación (HSEQ) → revisión (el líder que HSEQ asigne)
--   → aprobación (Gerencia) → aprobado → publicado (HSEQ)
-- Al publicar una versión, la publicada anterior queda obsoleta.
-- Quien revisa o aprueba puede devolverla a creación con comentarios.
--
-- Lectura de lo publicado: HSEQ, Gerencia y RRHH siempre; los líderes
-- que HSEQ autorice (uno a uno o "todos los líderes"); y todo el
-- personal cuando el documento se marca "visible para colaboradores".
--
-- Correos: cada cambio en PESV, HSEQ y la documentación queda en
-- `cambios_sig`; cada 15 minutos se arma un resumen y se envía al
-- correo corporativo de cada líder. Los pasos del flujo (revisar,
-- aprobar, publicar, devolver) se avisan de inmediato a quien le toca.
-- El envío lo hace la Edge Function `correo-enviar` (Google Workspace).
-- La programación está en supabase_correo_cron.sql.
-- ═══════════════════════════════════════════════════════════════

-- ─── 1. Permisos ─────────────────────────────────────────────
-- Gestiona (crea, edita, publica): líder de HSEQ (área 14) y superadmin
create or replace function public.fn_gd_gestiona() returns boolean
  language sql stable security definer set search_path = public as
$$ select coalesce(public.fn_rol() = 'superadmin', false)
       or coalesce(public.fn_rol() = 'lider_area' and public.fn_es_mi_area('14'), false) $$;

-- Aprueba: Gerencia (y superadmin)
create or replace function public.fn_gd_aprueba() returns boolean
  language sql stable security definer set search_path = public as
$$ select coalesce(public.fn_rol() in ('gerencia', 'superadmin'), false) $$;

-- Ve todo (incluidas versiones en curso y obsoletas): HSEQ, Gerencia y RRHH
create or replace function public.fn_gd_lee_todo() returns boolean
  language sql stable security definer set search_path = public as
$$ select public.fn_gd_gestiona()
       or coalesce(public.fn_rol() in ('gerencia', 'analista_rrhh', 'lider_rrhh'), false) $$;

-- ─── 2. Tablas ───────────────────────────────────────────────
create table if not exists public.gd_documentos (
  id                    text primary key,
  codigo                text not null,
  nombre                text not null,
  tipo                  text not null default 'procedimiento',
  area_id               text,                 -- proceso / área dueña
  descripcion           text default '',
  frecuencia_meses      int  default 12,      -- cada cuánto se revisa
  visible_colaboradores boolean not null default false,
  lectura_todos_lideres boolean not null default false,
  version_publicada_id  text,
  version_publicada     int,
  publicado_at          timestamptz,
  creado_por            uuid default auth.uid(),
  creado_nombre         text default '',
  created_at            timestamptz default now(),
  updated_at            timestamptz default now()
);
create unique index if not exists gd_documentos_codigo_uq on public.gd_documentos (upper(codigo));

create table if not exists public.gd_versiones (
  id                    text primary key,
  doc_id                text not null references public.gd_documentos(id) on delete cascade,
  numero                int  not null,
  estado                text not null default 'creacion'
                        check (estado in ('creacion','revision','aprobacion','aprobado','publicado','obsoleto')),
  descripcion_cambio    text default '',
  archivo_ruta          text,
  archivo_nombre        text,
  archivo_tamano        bigint default 0,
  revisor_user          uuid,
  revisor_nombre        text default '',
  enviado_revision_at   timestamptz,
  revisado_at           timestamptz,
  revision_comentario   text default '',
  aprobador_nombre      text default '',
  aprobado_at           timestamptz,
  aprobacion_comentario text default '',
  publicado_por         text default '',
  publicado_at          timestamptz,
  obsoleto_at           timestamptz,
  devoluciones          int  default 0,
  ultimo_comentario     text default '',
  creado_por            uuid default auth.uid(),
  creado_nombre         text default '',
  created_at            timestamptz default now(),
  updated_at            timestamptz default now(),
  unique (doc_id, numero)
);
-- Solo una versión en curso por documento
create unique index if not exists gd_versiones_en_curso_uq on public.gd_versiones (doc_id)
  where estado in ('creacion','revision','aprobacion','aprobado');
create index if not exists gd_versiones_estado_idx  on public.gd_versiones (estado);
create index if not exists gd_versiones_revisor_idx on public.gd_versiones (revisor_user);

create table if not exists public.gd_historial (
  id             bigserial primary key,
  doc_id         text not null references public.gd_documentos(id) on delete cascade,
  version_id     text,
  numero         int,
  accion         text not null,
  de_estado      text,
  a_estado       text,
  comentario     text default '',
  usuario        uuid default auth.uid(),
  usuario_nombre text default '',
  fecha          timestamptz default now()
);
create index if not exists gd_historial_doc_idx on public.gd_historial (doc_id, fecha desc);

create table if not exists public.gd_lectores (
  doc_id         text not null references public.gd_documentos(id) on delete cascade,
  user_id        uuid not null,
  autorizado_por text default '',
  created_at     timestamptz default now(),
  primary key (doc_id, user_id)
);

-- Registro de cambios de PESV, HSEQ y documentación (para el resumen por correo)
create table if not exists public.cambios_sig (
  id             bigserial primary key,
  modulo         text not null,   -- 'PESV' | 'HSEQ' | 'Documentación'
  tabla          text not null,
  accion         text not null,
  registro_id    text,
  detalle        text default '',
  usuario_nombre text default '',
  fecha          timestamptz default now(),
  notificado_at  timestamptz
);
create index if not exists cambios_sig_pend_idx on public.cambios_sig (id) where notificado_at is null;

-- Cola de correos
create table if not exists public.correo_cola (
  id         bigserial primary key,
  para       text not null,
  asunto     text not null,
  html       text not null,
  tipo       text default '',
  estado     text not null default 'pendiente' check (estado in ('pendiente','enviando','enviado','error')),
  intentos   int  default 0,
  error      text default '',
  creado     timestamptz default now(),
  tomado_at  timestamptz,
  enviado_at timestamptz
);
create index if not exists correo_cola_pend_idx on public.correo_cola (id) where estado in ('pendiente','enviando');

-- ─── 3. Funciones de lectura ─────────────────────────────────
create or replace function public.fn_gd_puede_leer_doc(p_doc text) returns boolean
  language plpgsql stable security definer set search_path = public as
$$
declare d record;
begin
  if auth.uid() is null then return false; end if;
  if public.fn_gd_lee_todo() then return true; end if;
  select visible_colaboradores, lectura_todos_lideres into d from public.gd_documentos where id = p_doc;
  if not found then return false; end if;
  if d.visible_colaboradores then return true; end if;
  if d.lectura_todos_lideres and public.fn_rol() in ('lider_area', 'lider_rrhh') then return true; end if;
  return exists (select 1 from public.gd_lectores l where l.doc_id = p_doc and l.user_id = auth.uid());
end $$;

create or replace function public.fn_gd_ve_version(p_version text) returns boolean
  language plpgsql stable security definer set search_path = public as
$$
declare v record;
begin
  if auth.uid() is null then return false; end if;
  if public.fn_gd_lee_todo() then return true; end if;
  select doc_id, estado, revisor_user into v from public.gd_versiones where id = p_version;
  if not found then return false; end if;
  if v.revisor_user = auth.uid() then return true; end if;
  return v.estado = 'publicado' and public.fn_gd_puede_leer_doc(v.doc_id);
end $$;

create or replace function public.fn_gd_ve_doc(p_doc text) returns boolean
  language sql stable security definer set search_path = public as
$$ select auth.uid() is not null and (
       public.fn_gd_lee_todo()
    or exists (select 1 from public.gd_versiones v where v.doc_id = p_doc and v.revisor_user = auth.uid())
    or (public.fn_gd_puede_leer_doc(p_doc)
        and exists (select 1 from public.gd_documentos d where d.id = p_doc and d.version_publicada_id is not null))) $$;

create or replace function public.fn_gd_version_editable(p_version text) returns boolean
  language sql stable security definer set search_path = public as
$$ select exists (select 1 from public.gd_versiones where id = p_version and estado = 'creacion') $$;

create or replace function public.fn_gd_doc_publicado_alguna_vez(p_doc text) returns boolean
  language sql stable security definer set search_path = public as
$$ select exists (select 1 from public.gd_versiones where doc_id = p_doc and estado in ('publicado', 'obsoleto')) $$;

create or replace function public.fn_gd_nombre_usuario() returns text
  language sql stable security definer set search_path = public as
$$ select coalesce((select nullif(nombre, '') from public.perfiles where user_id = auth.uid()), 'Sistema') $$;

-- ─── 4. RLS ──────────────────────────────────────────────────
alter table public.gd_documentos enable row level security;
alter table public.gd_versiones  enable row level security;
alter table public.gd_historial  enable row level security;
alter table public.gd_lectores   enable row level security;
alter table public.cambios_sig   enable row level security;
alter table public.correo_cola   enable row level security;

drop policy if exists gd_doc_sel on public.gd_documentos;
drop policy if exists gd_doc_ins on public.gd_documentos;
drop policy if exists gd_doc_upd on public.gd_documentos;
drop policy if exists gd_doc_del on public.gd_documentos;
create policy gd_doc_sel on public.gd_documentos for select to authenticated using (public.fn_gd_ve_doc(id));
create policy gd_doc_ins on public.gd_documentos for insert to authenticated with check (public.fn_gd_gestiona());
create policy gd_doc_upd on public.gd_documentos for update to authenticated
  using (public.fn_gd_gestiona()) with check (public.fn_gd_gestiona());
-- Borrar solo si nunca se publicó (lo publicado se conserva como evidencia)
create policy gd_doc_del on public.gd_documentos for delete to authenticated
  using (public.fn_gd_gestiona() and not public.fn_gd_doc_publicado_alguna_vez(id));

drop policy if exists gd_ver_sel on public.gd_versiones;
drop policy if exists gd_ver_ins on public.gd_versiones;
drop policy if exists gd_ver_upd on public.gd_versiones;
drop policy if exists gd_ver_del on public.gd_versiones;
create policy gd_ver_sel on public.gd_versiones for select to authenticated using (public.fn_gd_ve_version(id));
create policy gd_ver_ins on public.gd_versiones for insert to authenticated
  with check (public.fn_gd_gestiona() and estado = 'creacion');
create policy gd_ver_upd on public.gd_versiones for update to authenticated
  using (public.fn_gd_gestiona() and estado = 'creacion')
  with check (public.fn_gd_gestiona() and estado = 'creacion');
create policy gd_ver_del on public.gd_versiones for delete to authenticated
  using (public.fn_gd_gestiona() and estado = 'creacion');

drop policy if exists gd_his_sel on public.gd_historial;
create policy gd_his_sel on public.gd_historial for select to authenticated
  using (public.fn_gd_lee_todo()
         or exists (select 1 from public.gd_versiones v where v.doc_id = gd_historial.doc_id and v.revisor_user = auth.uid()));

drop policy if exists gd_lec_sel on public.gd_lectores;
drop policy if exists gd_lec_ins on public.gd_lectores;
drop policy if exists gd_lec_del on public.gd_lectores;
create policy gd_lec_sel on public.gd_lectores for select to authenticated
  using (public.fn_gd_lee_todo() or user_id = auth.uid());
create policy gd_lec_ins on public.gd_lectores for insert to authenticated with check (public.fn_gd_gestiona());
create policy gd_lec_del on public.gd_lectores for delete to authenticated using (public.fn_gd_gestiona());

-- Cola de correos y cambios: solo lectura para HSEQ y superadmin (diagnóstico)
drop policy if exists correo_sel on public.correo_cola;
create policy correo_sel on public.correo_cola for select to authenticated using (public.fn_gd_gestiona());
drop policy if exists cambios_sel on public.cambios_sig;
create policy cambios_sel on public.cambios_sig for select to authenticated using (public.fn_gd_gestiona());

-- ─── 5. Disparadores de control ──────────────────────────────
-- Versión: número automático; los campos del flujo solo los cambia gd_transicion()
create or replace function public.fn_gd_version_control() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  if current_setting('gd.rpc', true) = '1' then
    new.updated_at := now();
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.estado := 'creacion';
    new.numero := coalesce((select max(numero) from public.gd_versiones where doc_id = new.doc_id), 0) + 1;
    new.creado_por := auth.uid();
    new.creado_nombre := public.fn_gd_nombre_usuario();
    new.revisor_user := null; new.revisor_nombre := '';
    new.enviado_revision_at := null; new.revisado_at := null; new.aprobado_at := null;
    new.publicado_at := null; new.obsoleto_at := null; new.devoluciones := 0;
    new.aprobador_nombre := ''; new.publicado_por := ''; new.ultimo_comentario := '';
    new.revision_comentario := ''; new.aprobacion_comentario := '';
    new.created_at := now(); new.updated_at := now();
    return new;
  end if;
  -- UPDATE directo (HSEQ, versión en creación): solo descripción y archivo
  new := jsonb_populate_record(new, to_jsonb(old)
           - array['descripcion_cambio','archivo_ruta','archivo_nombre','archivo_tamano']);
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists trg_gd_version_control on public.gd_versiones;
create trigger trg_gd_version_control before insert or update on public.gd_versiones
  for each row execute function public.fn_gd_version_control();

-- Documento: la versión publicada solo la fija gd_transicion()
create or replace function public.fn_gd_doc_control() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  if current_setting('gd.rpc', true) = '1' then new.updated_at := now(); return new; end if;
  if tg_op = 'INSERT' then
    new.version_publicada_id := null; new.version_publicada := null; new.publicado_at := null;
    new.creado_por := auth.uid(); new.creado_nombre := public.fn_gd_nombre_usuario();
    new.created_at := now();
  else
    new.id                   := old.id;
    new.version_publicada_id := old.version_publicada_id;
    new.version_publicada    := old.version_publicada;
    new.publicado_at         := old.publicado_at;
    new.creado_por           := old.creado_por;
    new.creado_nombre        := old.creado_nombre;
    new.created_at           := old.created_at;
  end if;
  new.codigo := upper(trim(new.codigo));
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists trg_gd_doc_control on public.gd_documentos;
create trigger trg_gd_doc_control before insert or update on public.gd_documentos
  for each row execute function public.fn_gd_doc_control();

-- ─── 6. Correos: utilidades ──────────────────────────────────
create or replace function public.fn_html(t text) returns text
  language sql immutable set search_path = public as
$$ select replace(replace(replace(replace(coalesce(t, ''), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;') $$;

-- Correos corporativos de los líderes (líderes de área, líder RRHH y gerencia)
create or replace function public.fn_correos_lideres() returns text[]
  language sql stable security definer set search_path = public as
$$ select coalesce(array_agg(distinct lower(trim(correo_corporativo))), '{}')
     from public.perfiles
    where activo is not false and rol in ('lider_area', 'lider_rrhh', 'gerencia')
      and coalesce(trim(correo_corporativo), '') like '%_@_%' $$;

create or replace function public.fn_correos_de_usuarios(p_users uuid[]) returns text[]
  language sql stable security definer set search_path = public as
$$ select coalesce(array_agg(distinct lower(trim(correo_corporativo))), '{}')
     from public.perfiles
    where user_id = any(p_users) and activo is not false
      and coalesce(trim(correo_corporativo), '') like '%_@_%' $$;

create or replace function public.fn_correos_gerencia() returns text[]
  language sql stable security definer set search_path = public as
$$ select public.fn_correos_de_usuarios(array(select user_id from public.perfiles where rol = 'gerencia' and activo is not false)) $$;

create or replace function public.fn_correos_hseq() returns text[]
  language sql stable security definer set search_path = public as
$$ select public.fn_correos_de_usuarios(array(
     select distinct p.user_id from public.perfiles p
      where p.activo is not false and p.rol = 'lider_area'
        and (p.area_id::text = '14'
             or exists (select 1 from public.lideres_areas la where la.user_id = p.user_id and la.area_id::text = '14')))) $$;

-- Plantilla del correo
create or replace function public.fn_correo_plantilla(p_titulo text, p_cuerpo text) returns text
  language sql immutable set search_path = public as
$$ select '<div style="font-family:Arial,Helvetica,sans-serif;max-width:640px;margin:auto;color:#1e293b">'
       || '<div style="background:#111f4d;color:#fff;padding:16px 20px;border-radius:8px 8px 0 0">'
       || '<div style="font-size:12px;opacity:.8">Special Car · Sistema Integrado de Gestión</div>'
       || '<div style="font-size:18px;font-weight:bold;margin-top:4px">' || public.fn_html(p_titulo) || '</div></div>'
       || '<div style="border:1px solid #e2e8f0;border-top:0;padding:18px 20px;border-radius:0 0 8px 8px;font-size:14px;line-height:1.5">'
       || p_cuerpo
       || '<p style="margin-top:22px"><a href="https://intranet.specialcar.com.co" style="background:#111f4d;color:#fff;padding:9px 16px;border-radius:6px;text-decoration:none">Abrir la intranet</a></p>'
       || '<p style="font-size:11px;color:#94a3b8;margin-top:18px">Mensaje automático de la intranet de Special Car. No respondas a este correo.</p>'
       || '</div></div>' $$;

create or replace function public.fn_correo_encolar(p_para text[], p_asunto text, p_titulo text, p_cuerpo text, p_tipo text default '')
  returns int language plpgsql security definer set search_path = public as
$$
declare n int := 0; c text;
begin
  foreach c in array coalesce(p_para, '{}') loop
    if coalesce(c, '') like '%_@_%' then
      insert into public.correo_cola (para, asunto, html, tipo)
      values (c, left(p_asunto, 200), public.fn_correo_plantilla(p_titulo, p_cuerpo), p_tipo);
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

create or replace function public.fn_registrar_cambio_sig(p_modulo text, p_tabla text, p_accion text, p_id text, p_detalle text)
  returns void language sql security definer set search_path = public as
$$ insert into public.cambios_sig (modulo, tabla, accion, registro_id, detalle, usuario_nombre)
   values (p_modulo, p_tabla, p_accion, p_id, left(coalesce(p_detalle, ''), 300), public.fn_gd_nombre_usuario()) $$;

-- Disparador genérico para PESV y HSEQ: args (módulo, nombre legible de la tabla)
create or replace function public.fn_trg_cambio_sig() returns trigger
  language plpgsql security definer set search_path = public as
$$
declare r jsonb; det text;
begin
  if auth.uid() is null then return coalesce(new, old); end if;
  r := to_jsonb(coalesce(new, old));
  det := coalesce(nullif(r->>'titulo', ''), nullif(r->>'nombre', ''), nullif(r->>'name', ''),
                  nullif(r->>'tema', ''), nullif(r->>'codigo', ''), nullif(r->>'anio', ''), r->>'id', '');
  perform public.fn_registrar_cambio_sig(tg_argv[0], tg_argv[1],
    case tg_op when 'INSERT' then 'creó' when 'UPDATE' then 'modificó' else 'eliminó' end, r->>'id', det);
  return coalesce(new, old);
end $$;

do $$
declare t record;
begin
  for t in select * from (values
      ('pesv_evaluaciones',         'PESV', 'Evaluación PESV'),
      ('pesv_autoevaluaciones',     'PESV', 'Autoevaluación PESV'),
      ('pesv_equipos',              'PESV', 'Equipos y vehículos'),
      ('pesv_pruebas',              'PESV', 'Pruebas a conductores'),
      ('hseq_documentos',           'HSEQ', 'Documentos HSEQ'),
      ('hseq_certificaciones',      'HSEQ', 'Certificaciones'),
      ('capacitaciones',            'HSEQ', 'Capacitaciones'),
      ('capacitacion_asignaciones', 'HSEQ', 'Asignación de capacitaciones'),
      ('certificados_externos',     'HSEQ', 'Certificados externos'),
      ('comite_actas',              'HSEQ', 'Actas de comités'),
      ('comite_miembros',           'HSEQ', 'Integrantes de comités')) as x(tabla, modulo, etiqueta)
  loop
    if to_regclass('public.' || t.tabla) is not null then
      execute format('drop trigger if exists trg_cambio_sig on public.%I', t.tabla);
      execute format('create trigger trg_cambio_sig after insert or update or delete on public.%I
                      for each row execute function public.fn_trg_cambio_sig(%L, %L)', t.tabla, t.modulo, t.etiqueta);
    end if;
  end loop;
end $$;

-- Documentación: altas y cambios del listado maestro y de las versiones
create or replace function public.fn_trg_cambio_gd() returns trigger
  language plpgsql security definer set search_path = public as
$$
declare d record; r jsonb := to_jsonb(coalesce(new, old));
begin
  if auth.uid() is null or current_setting('gd.rpc', true) = '1' then return coalesce(new, old); end if;
  if tg_table_name = 'gd_documentos' then
    perform public.fn_registrar_cambio_sig('Documentación', 'Listado maestro',
      case tg_op when 'INSERT' then 'creó' when 'UPDATE' then 'modificó' else 'eliminó' end,
      r->>'id', (r->>'codigo') || ' · ' || (r->>'nombre'));
  else
    select codigo, nombre into d from public.gd_documentos where id = r->>'doc_id';
    perform public.fn_registrar_cambio_sig('Documentación', 'Versiones',
      case tg_op when 'INSERT' then 'creó la versión ' when 'UPDATE' then 'modificó la versión ' else 'eliminó la versión ' end || (r->>'numero'),
      r->>'doc_id', coalesce(d.codigo || ' · ' || d.nombre, ''));
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists trg_cambio_gd on public.gd_documentos;
create trigger trg_cambio_gd after insert or update or delete on public.gd_documentos
  for each row execute function public.fn_trg_cambio_gd();
drop trigger if exists trg_cambio_gd on public.gd_versiones;
create trigger trg_cambio_gd after insert or update or delete on public.gd_versiones
  for each row execute function public.fn_trg_cambio_gd();

-- ─── 7. Flujo de estados ─────────────────────────────────────
-- p_accion: enviar_revision | aprobar_revision | aprobar | publicar | devolver
create or replace function public.gd_transicion(p_version text, p_accion text,
                                                p_comentario text default '', p_revisor uuid default null)
  returns jsonb language plpgsql security definer set search_path = public as
$$
declare
  v public.gd_versiones; d public.gd_documentos;
  yo text := public.fn_gd_nombre_usuario();
  com text := trim(coalesce(p_comentario, ''));
  nuevo text; rev record; etiqueta text; cuerpo text; obsoletas int := 0;
begin
  if auth.uid() is null then raise exception 'Sesión no válida' using errcode = 'P0001'; end if;
  select * into v from public.gd_versiones where id = p_version for update;
  if not found then raise exception 'La versión no existe' using errcode = 'P0001'; end if;
  select * into d from public.gd_documentos where id = v.doc_id for update;
  etiqueta := d.codigo || ' · ' || d.nombre || ' (v' || v.numero || ')';
  perform set_config('gd.rpc', '1', true);

  if p_accion = 'enviar_revision' then
    if not public.fn_gd_gestiona() then raise exception 'Solo HSEQ envía documentos a revisión' using errcode = 'P0001'; end if;
    if v.estado <> 'creacion' then raise exception 'La versión no está en creación' using errcode = 'P0001'; end if;
    if coalesce(v.archivo_ruta, '') = '' then raise exception 'Adjunta el archivo antes de enviarlo a revisión' using errcode = 'P0001'; end if;
    select p.user_id, p.nombre into rev from public.perfiles p
     where p.user_id = coalesce(p_revisor, v.revisor_user) and p.activo is not false
       and p.rol in ('lider_area', 'lider_rrhh', 'gerencia', 'superadmin', 'analista_rrhh');
    if not found then raise exception 'Elige un líder activo para revisar el documento' using errcode = 'P0001'; end if;
    nuevo := 'revision';
    update public.gd_versiones set estado = nuevo, revisor_user = rev.user_id, revisor_nombre = coalesce(rev.nombre, ''),
           enviado_revision_at = now(), revisado_at = null, ultimo_comentario = com where id = v.id;
    insert into public.notificaciones (id, para_user_id, titulo, mensaje, tipo, ref_tabla, ref_id, vista, creada_por)
    values ('gd' || replace(gen_random_uuid()::text, '-', ''), rev.user_id, '📝 Documento para revisar',
            etiqueta || ' — enviado por ' || yo, 'gd', 'gd_versiones', v.id, 'sgd', yo);
    cuerpo := '<p>Hola ' || public.fn_html(rev.nombre) || ',</p><p><b>' || public.fn_html(yo) || '</b> te asignó la revisión del documento:</p>'
           || '<p style="font-size:16px"><b>' || public.fn_html(etiqueta) || '</b></p>'
           || case when com <> '' then '<p>Comentario: ' || public.fn_html(com) || '</p>' else '' end
           || '<p>Ingresa a <b>Gestión documental SIG → Mis pendientes</b> para aprobar la revisión o devolverlo con observaciones.</p>';
    perform public.fn_correo_encolar(public.fn_correos_de_usuarios(array[rev.user_id]),
            'Documento para revisar: ' || etiqueta, 'Documento para revisar', cuerpo, 'gd_revision');

  elsif p_accion = 'aprobar_revision' then
    if v.estado <> 'revision' then raise exception 'La versión no está en revisión' using errcode = 'P0001'; end if;
    if v.revisor_user is distinct from auth.uid() and public.fn_rol() <> 'superadmin' then
      raise exception 'Solo el revisor asignado puede aprobar la revisión' using errcode = 'P0001'; end if;
    nuevo := 'aprobacion';
    update public.gd_versiones set estado = nuevo, revisado_at = now(), revision_comentario = com, ultimo_comentario = com where id = v.id;
    insert into public.notificaciones (id, para_rol, titulo, mensaje, tipo, ref_tabla, ref_id, vista, creada_por)
    values ('gd' || replace(gen_random_uuid()::text, '-', ''), 'gerencia', '✅ Documento para aprobar',
            etiqueta || ' — revisado por ' || yo, 'gd', 'gd_versiones', v.id, 'sgd', yo);
    cuerpo := '<p>El documento <b>' || public.fn_html(etiqueta) || '</b> fue revisado por <b>' || public.fn_html(yo)
           || '</b> y está pendiente de la aprobación de Gerencia.</p>'
           || case when com <> '' then '<p>Observaciones del revisor: ' || public.fn_html(com) || '</p>' else '' end;
    perform public.fn_correo_encolar(public.fn_correos_gerencia(),
            'Documento para aprobar: ' || etiqueta, 'Documento pendiente de aprobación', cuerpo, 'gd_aprobacion');

  elsif p_accion = 'aprobar' then
    if v.estado <> 'aprobacion' then raise exception 'La versión no está pendiente de aprobación' using errcode = 'P0001'; end if;
    if not public.fn_gd_aprueba() then raise exception 'Solo Gerencia aprueba documentos' using errcode = 'P0001'; end if;
    nuevo := 'aprobado';
    update public.gd_versiones set estado = nuevo, aprobado_at = now(), aprobador_nombre = yo,
           aprobacion_comentario = com, ultimo_comentario = com where id = v.id;
    insert into public.notificaciones (id, para_rol, titulo, mensaje, tipo, ref_tabla, ref_id, vista, creada_por)
    values ('gd' || replace(gen_random_uuid()::text, '-', ''), 'hseq', '📢 Documento aprobado: listo para publicar',
            etiqueta || ' — aprobado por ' || yo, 'gd', 'gd_versiones', v.id, 'sgd', yo);
    cuerpo := '<p>Gerencia (<b>' || public.fn_html(yo) || '</b>) aprobó el documento <b>' || public.fn_html(etiqueta)
           || '</b>. Ya puedes publicarlo.</p>'
           || case when com <> '' then '<p>Comentario: ' || public.fn_html(com) || '</p>' else '' end;
    perform public.fn_correo_encolar(public.fn_correos_hseq(),
            'Documento aprobado: ' || etiqueta, 'Documento aprobado', cuerpo, 'gd_aprobado');

  elsif p_accion = 'publicar' then
    if not public.fn_gd_gestiona() then raise exception 'Solo HSEQ publica documentos' using errcode = 'P0001'; end if;
    if v.estado <> 'aprobado' then raise exception 'Solo se publica una versión aprobada por Gerencia' using errcode = 'P0001'; end if;
    nuevo := 'publicado';
    with o as (
      update public.gd_versiones set estado = 'obsoleto', obsoleto_at = now()
       where doc_id = v.doc_id and estado = 'publicado' and id <> v.id
      returning id, numero
    ), h as (
      insert into public.gd_historial (doc_id, version_id, numero, accion, de_estado, a_estado, comentario, usuario_nombre)
      select v.doc_id, o.id, o.numero, 'obsoleta', 'publicado', 'obsoleto', 'Reemplazada por la versión ' || v.numero, yo from o
      returning 1
    ) select count(*) into obsoletas from h;
    update public.gd_versiones set estado = nuevo, publicado_at = now(), publicado_por = yo, ultimo_comentario = com where id = v.id;
    update public.gd_documentos set version_publicada_id = v.id, version_publicada = v.numero, publicado_at = now() where id = d.id;
    cuerpo := '<p>Se publicó la versión <b>' || v.numero || '</b> del documento <b>' || public.fn_html(d.codigo || ' · ' || d.nombre) || '</b>.</p>'
           || case when obsoletas > 0 then '<p>La versión anterior quedó <b>obsoleta</b> y ya no debe usarse.</p>' else '' end
           || case when coalesce(v.descripcion_cambio, '') <> '' then '<p>Cambios: ' || public.fn_html(v.descripcion_cambio) || '</p>' else '' end
           || '<p>Publicado por ' || public.fn_html(yo) || '.</p>';
    perform public.fn_correo_encolar(public.fn_correos_lideres(),
            'Documento publicado: ' || etiqueta, 'Nueva versión publicada', cuerpo, 'gd_publicado');

  elsif p_accion = 'devolver' then
    if com = '' then raise exception 'Escribe el motivo de la devolución' using errcode = 'P0001'; end if;
    if v.estado = 'revision' then
      if v.revisor_user is distinct from auth.uid() and public.fn_rol() <> 'superadmin' then
        raise exception 'Solo el revisor asignado puede devolver el documento' using errcode = 'P0001'; end if;
    elsif v.estado = 'aprobacion' then
      if not public.fn_gd_aprueba() then raise exception 'Solo Gerencia puede devolver en aprobación' using errcode = 'P0001'; end if;
    elsif v.estado = 'aprobado' then
      if not public.fn_gd_gestiona() then raise exception 'Solo HSEQ puede devolver un documento aprobado' using errcode = 'P0001'; end if;
    else
      raise exception 'Esta versión no se puede devolver' using errcode = 'P0001';
    end if;
    nuevo := 'creacion';
    update public.gd_versiones set estado = nuevo, devoluciones = devoluciones + 1, ultimo_comentario = com,
           revisado_at = null, aprobado_at = null, aprobador_nombre = '' where id = v.id;
    insert into public.notificaciones (id, para_rol, titulo, mensaje, tipo, ref_tabla, ref_id, vista, creada_por)
    values ('gd' || replace(gen_random_uuid()::text, '-', ''), 'hseq', '↩️ Documento devuelto',
            etiqueta || ' — ' || yo || ': ' || left(com, 140), 'gd', 'gd_versiones', v.id, 'sgd', yo);
    cuerpo := '<p><b>' || public.fn_html(yo) || '</b> devolvió el documento <b>' || public.fn_html(etiqueta) || '</b> para ajustes.</p>'
           || '<p style="background:#fef3c7;padding:10px;border-radius:6px">Motivo: ' || public.fn_html(com) || '</p>';
    perform public.fn_correo_encolar(public.fn_correos_hseq(),
            'Documento devuelto: ' || etiqueta, 'Documento devuelto', cuerpo, 'gd_devuelto');
  else
    raise exception 'Acción no reconocida' using errcode = 'P0001';
  end if;

  insert into public.gd_historial (doc_id, version_id, numero, accion, de_estado, a_estado, comentario, usuario_nombre)
  values (v.doc_id, v.id, v.numero, p_accion, v.estado, nuevo, com, yo);
  perform public.fn_registrar_cambio_sig('Documentación', 'Flujo de aprobación',
    case p_accion when 'enviar_revision' then 'envió a revisión' when 'aprobar_revision' then 'aprobó la revisión de'
                  when 'aprobar' then 'aprobó' when 'publicar' then 'publicó' else 'devolvió' end,
    v.doc_id, etiqueta);
  return (select to_jsonb(x) from public.gd_versiones x where x.id = v.id);
end $$;

-- Registro en el historial de la creación de documentos y versiones
create or replace function public.fn_gd_historial_alta() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  if current_setting('gd.rpc', true) = '1' then return new; end if;
  if tg_table_name = 'gd_documentos' then
    insert into public.gd_historial (doc_id, accion, a_estado, usuario_nombre)
    values (new.id, case when tg_op = 'INSERT' then 'crear_documento' else 'editar_documento' end, null, public.fn_gd_nombre_usuario());
  elsif tg_op = 'INSERT' then
    insert into public.gd_historial (doc_id, version_id, numero, accion, a_estado, comentario, usuario_nombre)
    values (new.doc_id, new.id, new.numero, 'crear_version', 'creacion', new.descripcion_cambio, public.fn_gd_nombre_usuario());
  end if;
  return new;
end $$;
drop trigger if exists trg_gd_historial_alta on public.gd_documentos;
create trigger trg_gd_historial_alta after insert or update on public.gd_documentos
  for each row execute function public.fn_gd_historial_alta();
drop trigger if exists trg_gd_historial_alta on public.gd_versiones;
create trigger trg_gd_historial_alta after insert on public.gd_versiones
  for each row execute function public.fn_gd_historial_alta();

-- Líderes que pueden revisar o ser autorizados como lectores
create or replace function public.gd_lideres() returns table (user_id uuid, nombre text, rol text, areas text[], correo text)
  language plpgsql stable security definer set search_path = public as
$$
begin
  if not public.fn_gd_lee_todo() then return; end if;
  return query
  select p.user_id, coalesce(p.nombre, ''), p.rol,
         coalesce((select array_agg(a.name order by a.name) from public.lideres_areas la
                     join public.areas a on a.id::text = la.area_id::text where la.user_id = p.user_id), '{}'::text[]),
         coalesce(p.correo_corporativo, '')
    from public.perfiles p
   where p.activo is not false and p.rol in ('lider_area', 'lider_rrhh', 'gerencia', 'analista_rrhh')
   order by p.nombre;
end $$;

-- Cuántas tareas del flujo le tocan al usuario actual
create or replace function public.gd_mis_pendientes() returns int
  language sql stable security definer set search_path = public as
$$ select (select count(*) from public.gd_versiones where estado = 'revision' and revisor_user = auth.uid())::int
        + case when public.fn_gd_aprueba() then (select count(*) from public.gd_versiones where estado = 'aprobacion')::int else 0 end
        + case when public.fn_gd_gestiona() then (select count(*) from public.gd_versiones where estado = 'aprobado')::int else 0 end $$;

-- ─── 8. Resumen periódico y envío ────────────────────────────
-- Arma un correo con los cambios pendientes de PESV, HSEQ y documentación
-- y lo deja en la cola para cada líder. Agrupa repeticiones (p. ej. muchas
-- ediciones seguidas de la misma evaluación PESV).
create or replace function public.fn_correo_armar_resumen() returns int
  language plpgsql security definer set search_path = public as
$$
declare tope bigint; cuerpo text := ''; m record; l record; n int := 0; total int;
begin
  select max(id) into tope from public.cambios_sig where notificado_at is null;
  if tope is null then return 0; end if;
  select count(*) into total from public.cambios_sig where notificado_at is null and id <= tope;
  for m in select modulo from public.cambios_sig where notificado_at is null and id <= tope
            group by modulo order by case modulo when 'Documentación' then 1 when 'HSEQ' then 2 else 3 end loop
    cuerpo := cuerpo || '<h3 style="color:#111f4d;margin:18px 0 6px;font-size:15px">'
           || case m.modulo when 'PESV' then '🚦 PESV · Seguridad Vial' when 'HSEQ' then '🛡 HSEQ' else '🗂 Documentación del SIG' end
           || '</h3><ul style="margin:0;padding-left:18px">';
    for l in select tabla, accion, detalle, usuario_nombre, count(*) veces, max(fecha) ultima
               from public.cambios_sig where notificado_at is null and id <= tope and modulo = m.modulo
              group by tabla, accion, detalle, usuario_nombre order by max(fecha) limit 60 loop
      cuerpo := cuerpo || '<li style="margin-bottom:4px"><b>' || public.fn_html(l.usuario_nombre) || '</b> '
             || public.fn_html(l.accion) || ' · ' || public.fn_html(l.tabla)
             || case when coalesce(l.detalle, '') <> '' then ': ' || public.fn_html(l.detalle) else '' end
             || case when l.veces > 1 then ' <span style="color:#64748b">(' || l.veces || ' cambios)</span>' else '' end
             || ' <span style="color:#94a3b8;font-size:12px">' || to_char(l.ultima at time zone 'America/Bogota', 'DD/MM HH24:MI') || '</span></li>';
    end loop;
    cuerpo := cuerpo || '</ul>';
  end loop;
  n := public.fn_correo_encolar(public.fn_correos_lideres(),
         'Cambios en el SIG: ' || total || ' novedad' || case when total = 1 then '' else 'es' end || ' (PESV, HSEQ y documentación)',
         'Resumen de cambios del Sistema Integrado de Gestión',
         '<p>Estas son las modificaciones registradas desde el último aviso:</p>' || cuerpo, 'resumen');
  update public.cambios_sig set notificado_at = now() where notificado_at is null and id <= tope;
  return n;
end $$;

-- La Edge Function toma lotes de la cola (evita envíos dobles)
create or replace function public.fn_correo_tomar(p_n int default 40)
  returns setof public.correo_cola language plpgsql security definer set search_path = public as
$$
begin
  update public.correo_cola set estado = 'pendiente'
   where estado = 'enviando' and tomado_at < now() - interval '10 minutes';
  return query
  update public.correo_cola c set estado = 'enviando', tomado_at = now(), intentos = c.intentos + 1
   where c.id in (select q.id from public.correo_cola q where q.estado = 'pendiente' and q.intentos < 5
                  order by q.id limit p_n for update skip locked)
  returning c.*;
end $$;

create or replace function public.fn_correo_resultado(p_id bigint, p_ok boolean, p_error text default '')
  returns void language sql security definer set search_path = public as
$$ update public.correo_cola
      set estado = case when p_ok then 'enviado' when intentos >= 5 then 'error' else 'pendiente' end,
          enviado_at = case when p_ok then now() else null end,
          error = case when p_ok then '' else left(coalesce(p_error, ''), 500) end
    where id = p_id $$;

-- Estado del envío, para la pestaña "Correos" de HSEQ
create or replace function public.gd_estado_correos() returns jsonb
  language plpgsql stable security definer set search_path = public as
$$
begin
  if not public.fn_gd_gestiona() then return null; end if;
  return jsonb_build_object(
    'pendientes',   (select count(*) from public.correo_cola where estado in ('pendiente','enviando')),
    'enviados_7d',  (select count(*) from public.correo_cola where estado = 'enviado' and enviado_at > now() - interval '7 days'),
    'errores',      (select count(*) from public.correo_cola where estado = 'error'),
    'ultimo_error', (select error from public.correo_cola where coalesce(error, '') <> '' order by id desc limit 1),
    'ultimo_envio', (select max(enviado_at) from public.correo_cola where estado = 'enviado'),
    'cambios_sin_avisar', (select count(*) from public.cambios_sig where notificado_at is null),
    'lideres_con_correo', (select count(*) from public.perfiles where activo is not false and rol in ('lider_area','lider_rrhh','gerencia')
                              and coalesce(trim(correo_corporativo), '') like '%_@_%'),
    'lideres_sin_correo', (select coalesce(jsonb_agg(coalesce(nombre, '') order by nombre), '[]'::jsonb) from public.perfiles
                            where activo is not false and rol in ('lider_area','lider_rrhh','gerencia')
                              and coalesce(trim(correo_corporativo), '') not like '%_@_%'));
end $$;

-- HSEQ: volver a intentar los correos que fallaron (p. ej. tras corregir la clave)
create or replace function public.gd_reintentar_correos() returns int
  language plpgsql security definer set search_path = public as
$$
declare n int;
begin
  if not public.fn_gd_gestiona() then raise exception 'Sin permiso' using errcode = 'P0001'; end if;
  update public.correo_cola set estado = 'pendiente', intentos = 0, error = ''
   where estado = 'error' or (estado = 'pendiente' and intentos > 0);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.gd_reintentar_correos() from public, anon;
grant execute on function public.gd_reintentar_correos() to authenticated;

-- ─── 9. Bucket privado 'sgd' (25 MB) ─────────────────────────
-- Ruta: <doc_id>/<version_id>/<archivo>
insert into storage.buckets (id, name, public, file_size_limit)
values ('sgd', 'sgd', false, 26214400)
on conflict (id) do update set public = false, file_size_limit = 26214400;

drop policy if exists sgd_sel on storage.objects;
drop policy if exists sgd_ins on storage.objects;
drop policy if exists sgd_del on storage.objects;
create policy sgd_sel on storage.objects for select to authenticated
  using (bucket_id = 'sgd' and public.fn_gd_ve_version(split_part(name, '/', 2)));
create policy sgd_ins on storage.objects for insert to authenticated
  with check (bucket_id = 'sgd' and public.fn_gd_gestiona() and public.fn_gd_version_editable(split_part(name, '/', 2)));
create policy sgd_del on storage.objects for delete to authenticated
  using (bucket_id = 'sgd' and public.fn_gd_gestiona() and public.fn_gd_version_editable(split_part(name, '/', 2)));

-- ─── 10. Privilegios de funciones ────────────────────────────
revoke all on function public.fn_gd_version_control() from public, anon, authenticated;
revoke all on function public.fn_gd_doc_control()     from public, anon, authenticated;
revoke all on function public.fn_trg_cambio_sig()     from public, anon, authenticated;
revoke all on function public.fn_trg_cambio_gd()      from public, anon, authenticated;
revoke all on function public.fn_gd_historial_alta()  from public, anon, authenticated;
revoke all on function public.fn_correo_encolar(text[], text, text, text, text)      from public, anon, authenticated;
revoke all on function public.fn_registrar_cambio_sig(text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.fn_correo_armar_resumen()                  from public, anon, authenticated;
revoke all on function public.fn_correo_tomar(int)                       from public, anon, authenticated;
revoke all on function public.fn_correo_resultado(bigint, boolean, text) from public, anon, authenticated;
revoke all on function public.fn_correos_lideres()           from public, anon, authenticated;
revoke all on function public.fn_correos_de_usuarios(uuid[]) from public, anon, authenticated;
revoke all on function public.fn_correos_gerencia()          from public, anon, authenticated;
revoke all on function public.fn_correos_hseq()              from public, anon, authenticated;
grant execute on function public.fn_correo_tomar(int), public.fn_correo_resultado(bigint, boolean, text),
                          public.fn_correo_armar_resumen() to service_role;
revoke all on function public.gd_transicion(text, text, text, uuid) from public, anon;
revoke all on function public.gd_lideres(), public.gd_mis_pendientes(), public.gd_estado_correos() from public, anon;
grant execute on function public.gd_transicion(text, text, text, uuid), public.gd_lideres(),
                          public.gd_mis_pendientes(), public.gd_estado_correos() to authenticated;
revoke all on function public.fn_gd_gestiona(), public.fn_gd_aprueba(), public.fn_gd_lee_todo(),
                       public.fn_gd_puede_leer_doc(text), public.fn_gd_ve_version(text), public.fn_gd_ve_doc(text),
                       public.fn_gd_version_editable(text), public.fn_gd_doc_publicado_alguna_vez(text),
                       public.fn_gd_nombre_usuario() from public, anon;
grant execute on function public.fn_gd_gestiona(), public.fn_gd_aprueba(), public.fn_gd_lee_todo(),
                       public.fn_gd_puede_leer_doc(text), public.fn_gd_ve_version(text), public.fn_gd_ve_doc(text),
                       public.fn_gd_version_editable(text), public.fn_gd_doc_publicado_alguna_vez(text),
                       public.fn_gd_nombre_usuario() to authenticated;

select pg_notify('pgrst', 'reload schema');
