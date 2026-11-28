-- ═══════════════════════════════════════════════════════════════
-- SPECIAL RRHH · LÍDERES DE ÁREA: correo corporativo y reemplazos
--   1. perfiles.correo_corporativo: se pide a cada líder para las
--      invitaciones del Comité de Líderes (Google Calendar).
--   2. Una persona retirada o con la cuenta desactivada deja de ser
--      líder de área automáticamente y queda una tarea pendiente
--      (lideres_reemplazos) para que RRHH o el Super Admin elijan
--      el reemplazo. La tarea sigue pendiente hasta que el área
--      tenga un líder nuevo (o se descarte porque no se requiere).
--   3. Tareas delegadas y Comité de Líderes: las crean Gerencia,
--      RRHH (líder y analista) y el Super Admin.
-- Requiere: supabase_capacitacion_gerencia.sql y supabase_comite_lideres.sql
-- Ejecutar en Supabase → SQL Editor (se puede ejecutar más de una vez).
-- ═══════════════════════════════════════════════════════════════

-- ─── Roles de apoyo ─────────────────────────────────────────
create or replace function public.fn_lider_rol()
  returns text language sql stable security definer set search_path = public as
$$ select rol from public.perfiles where user_id = auth.uid() and coalesce(activo, true) $$;

-- RRHH o Super Admin (quienes nombran líderes)
create or replace function public.fn_lider_gestiona()
  returns boolean language sql stable security definer set search_path = public as
$$ select coalesce(public.fn_lider_rol() in ('superadmin', 'lider_rrhh', 'analista_rrhh'), false) $$;

-- ═══════════════════════════════════════════════════════════════
-- 1 · CORREO CORPORATIVO
-- ═══════════════════════════════════════════════════════════════
alter table public.perfiles add column if not exists correo_corporativo text;
alter table public.perfiles add column if not exists correo_corporativo_at timestamptz;

-- Formato válido y no un buzón personal gratuito
create or replace function public.fn_correo_corporativo_valido(p text)
  returns boolean language sql immutable as
$$ select coalesce(lower(trim(p)) ~ '^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$'
     and split_part(lower(trim(p)), '@', 2) not in
       ('gmail.com', 'hotmail.com', 'hotmail.es', 'outlook.com', 'outlook.es', 'live.com', 'live.com.mx',
        'yahoo.com', 'yahoo.es', 'icloud.com', 'me.com', 'msn.com', 'aol.com', 'protonmail.com', 'proton.me'), false) $$;

-- El propio usuario (o RRHH / Super Admin para otro) guarda el correo corporativo
create or replace function public.perfil_guardar_correo_corporativo(p_correo text, p_user_id uuid default null)
  returns text language plpgsql security definer set search_path = public as
$$
declare destino uuid := coalesce(p_user_id, auth.uid()); limpio text := lower(trim(coalesce(p_correo, '')));
begin
  if auth.uid() is null then raise exception 'Sesión no válida'; end if;
  if destino <> auth.uid() and not public.fn_lider_gestiona() then
    raise exception 'Solo RRHH o el Super Admin pueden registrar el correo de otra persona';
  end if;
  if not public.fn_correo_corporativo_valido(limpio) then
    raise exception 'Escribe un correo corporativo válido (no gmail, hotmail, outlook u otro correo personal)';
  end if;
  update public.perfiles set correo_corporativo = limpio, correo_corporativo_at = now() where user_id = destino;
  if not found then raise exception 'No se encontró el perfil'; end if;
  return limpio;
end $$;
revoke all on function public.perfil_guardar_correo_corporativo(text, uuid) from public, anon;
grant execute on function public.perfil_guardar_correo_corporativo(text, uuid) to authenticated;

-- Líderes del comité: se invita al correo corporativo (si falta, al de la cuenta)
drop function if exists public.comite_lideres();
create or replace function public.comite_lideres()
  returns table (user_id uuid, nombre text, email text, rol text, area_id text, correo_corporativo boolean)
  language plpgsql stable security definer set search_path = public, auth as
$$
begin
  if not public.fn_comite_miembro() then
    raise exception 'Solo los miembros del Comité de Líderes pueden consultar esta lista';
  end if;
  return query
    select p.user_id, coalesce(nullif(p.nombre, ''), u.email::text)::text,
           coalesce(nullif(p.correo_corporativo, ''), u.email::text)::text, p.rol::text, p.area_id::text,
           coalesce(p.correo_corporativo, '') <> ''
      from public.perfiles p join auth.users u on u.id = p.user_id
     where coalesce(p.activo, true) and p.rol in ('gerencia', 'lider_rrhh', 'lider_area')
     order by case p.rol when 'gerencia' then 0 when 'lider_rrhh' then 1 else 2 end, 2;
end $$;
revoke all on function public.comite_lideres() from public, anon;
grant execute on function public.comite_lideres() to authenticated;

-- ═══════════════════════════════════════════════════════════════
-- 2 · REEMPLAZO DE LÍDERES INACTIVOS
-- ═══════════════════════════════════════════════════════════════
create table if not exists public.lideres_reemplazos (
  id                    text primary key default ('lr' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint || substr(md5(random()::text), 1, 4)),
  area_id               text not null,
  lider_saliente_ids    uuid[] not null default '{}',
  lider_saliente_nombre text default '',
  motivo                text default '',
  estado                text not null default 'pendiente' check (estado in ('pendiente', 'resuelto', 'descartado')),
  nuevo_lider_user_id   uuid,
  nuevo_lider_nombre    text default '',
  resuelto_por          text default '',
  nota                  text default '',
  created_at            timestamptz not null default now(),
  resuelto_at           timestamptz
);
create unique index if not exists lideres_reemplazos_pend_area on public.lideres_reemplazos (area_id) where estado = 'pendiente';
alter table public.lideres_reemplazos enable row level security;
drop policy if exists lr_sel on public.lideres_reemplazos;
create policy lr_sel on public.lideres_reemplazos for select to authenticated
  using (public.fn_lider_gestiona() or coalesce(public.fn_lider_rol() = 'gerencia', false));
-- Sin políticas de escritura: solo cambian por los triggers y las funciones de abajo

-- Deja (o actualiza) la tarea de reemplazo del área y avisa a RRHH y al Super Admin
create or replace function public.fn_registrar_reemplazo(p_area text, p_user uuid, p_nombre text, p_motivo text)
  returns void language plpgsql security definer set search_path = public as
$$
declare rid text;
begin
  if coalesce(p_area, '') = '' then return; end if;
  select id into rid from public.lideres_reemplazos where area_id = p_area and estado = 'pendiente';
  if rid is not null then
    update public.lideres_reemplazos
       set lider_saliente_ids = array_append(lider_saliente_ids, p_user),
           lider_saliente_nombre = trim(both ', ' from coalesce(lider_saliente_nombre, '') || ', ' || coalesce(p_nombre, '')),
           motivo = p_motivo
     where id = rid and not (p_user = any (lider_saliente_ids));
  else
    insert into public.lideres_reemplazos (area_id, lider_saliente_ids, lider_saliente_nombre, motivo)
    values (p_area, array[p_user], coalesce(p_nombre, ''), p_motivo) returning id into rid;
  end if;
  insert into public.notificaciones (id, para_rol, titulo, mensaje, tipo, ref_tabla, ref_id, vista, creada_por)
  select 'lr-' || rid || '-' || p_user || '-' || r, r,
         '👤 Área sin líder: elige el reemplazo',
         coalesce(nullif(p_nombre, ''), 'El líder') || ' dejó de ser líder del área ' || p_area || ' (' || p_motivo || ').',
         'alerta', 'lideres_reemplazos', rid, 'dashboard', 'Sistema'
    from unnest(array['rrhh', 'superadmin']) r
  on conflict (id) do nothing;
end $$;

-- a) Empleado retirado → su perfil deja de ser líder
create or replace function public.fn_emp_retiro_lider()
  returns trigger language plpgsql security definer set search_path = public as
$$
declare p record;
begin
  if coalesce(new.status, 'activo') = 'activo' or coalesce(old.status, 'activo') <> 'activo' then return new; end if;
  for p in select * from public.perfiles
            where rol = 'lider_area'
              and (emp_id = new.id or (coalesce(cedula, '') <> '' and regexp_replace(cedula, '[^0-9]', '', 'g') = regexp_replace(coalesce(new.cedula, ''), '[^0-9]', '', 'g')))
  loop
    perform public.fn_registrar_reemplazo(p.area_id, p.user_id, coalesce(nullif(p.nombre, ''), new.name), 'colaborador ' || coalesce(new.status, 'inactivo'));
    update public.perfiles set rol = 'empleado', area_id = null where user_id = p.user_id;
  end loop;
  return new;
end $$;
drop trigger if exists trg_emp_retiro_lider on public.empleados;
create trigger trg_emp_retiro_lider after update of status on public.empleados
  for each row execute function public.fn_emp_retiro_lider();

-- b) Cuenta desactivada → deja de ser líder; nadie retirado puede quedar como líder
create or replace function public.fn_perfil_lider_control()
  returns trigger language plpgsql security definer set search_path = public as
$$
begin
  if tg_op = 'UPDATE' and old.rol = 'lider_area' and new.rol = 'lider_area' and coalesce(new.activo, true) = false then
    perform public.fn_registrar_reemplazo(old.area_id, old.user_id, old.nombre, 'cuenta desactivada');
    new.rol := 'empleado'; new.area_id := null;
    return new;
  end if;
  if new.rol = 'lider_area' and coalesce(new.activo, true)
     and (tg_op = 'INSERT' or old.rol is distinct from new.rol or old.area_id is distinct from new.area_id or old.activo is distinct from new.activo) then
    if exists (select 1 from public.empleados e
                where (e.id = new.emp_id or (coalesce(new.cedula, '') <> '' and regexp_replace(coalesce(e.cedula, ''), '[^0-9]', '', 'g') = regexp_replace(new.cedula, '[^0-9]', '', 'g')))
                  and coalesce(e.status, 'activo') <> 'activo')
       and not exists (select 1 from public.empleados e
                where (e.id = new.emp_id or (coalesce(new.cedula, '') <> '' and regexp_replace(coalesce(e.cedula, ''), '[^0-9]', '', 'g') = regexp_replace(new.cedula, '[^0-9]', '', 'g')))
                  and coalesce(e.status, 'activo') = 'activo') then
      raise exception 'Esta persona está retirada: no puede quedar como líder de área';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_perfil_lider_control on public.perfiles;
create trigger trg_perfil_lider_control before insert or update on public.perfiles
  for each row execute function public.fn_perfil_lider_control();

-- c) Cuando el área recibe un líder (por cualquier medio) la tarea queda resuelta
create or replace function public.fn_perfil_lider_resuelve()
  returns trigger language plpgsql security definer set search_path = public as
$$
begin
  if new.rol = 'lider_area' and coalesce(new.activo, true) and coalesce(new.area_id, '') <> ''
     and (tg_op = 'INSERT' or old.rol is distinct from new.rol or old.area_id is distinct from new.area_id or old.activo is distinct from new.activo) then
    update public.lideres_reemplazos
       set estado = 'resuelto', nuevo_lider_user_id = new.user_id, nuevo_lider_nombre = coalesce(new.nombre, ''),
           resuelto_at = now(),
           resuelto_por = coalesce(nullif(resuelto_por, ''), (select nombre from public.perfiles where user_id = auth.uid()), 'Sistema')
     where area_id = new.area_id and estado = 'pendiente';
  end if;
  return new;
end $$;
drop trigger if exists trg_perfil_lider_resuelve on public.perfiles;
create trigger trg_perfil_lider_resuelve after insert or update on public.perfiles
  for each row execute function public.fn_perfil_lider_resuelve();

-- RRHH / Super Admin eligen el reemplazo
create or replace function public.asignar_lider_reemplazo(p_reemplazo text, p_emp_id text, p_correo text default null)
  returns text language plpgsql security definer set search_path = public as
$$
declare r record; e record; p record; quien text;
begin
  if not public.fn_lider_gestiona() then raise exception 'Solo RRHH o el Super Admin eligen líderes de área'; end if;
  select * into r from public.lideres_reemplazos where id = p_reemplazo;
  if r.id is null or r.estado <> 'pendiente' then raise exception 'La tarea ya no está pendiente'; end if;
  select * into e from public.empleados where id = p_emp_id;
  if e.id is null then raise exception 'Colaborador no encontrado'; end if;
  if coalesce(e.status, 'activo') <> 'activo' then raise exception 'El colaborador elegido no está activo'; end if;
  select * into p from public.perfiles
   where emp_id = e.id or (coalesce(cedula, '') <> '' and regexp_replace(cedula, '[^0-9]', '', 'g') = regexp_replace(coalesce(e.cedula, ''), '[^0-9]', '', 'g'))
   order by (emp_id = e.id) desc nulls last limit 1;
  if p.user_id is null then
    raise exception 'SIN_CUENTA: % aún no tiene cuenta de acceso. Créala desde su ficha de empleado y vuelve a asignarlo; la tarea sigue pendiente.', e.name;
  end if;
  if p.rol not in ('empleado', 'lider_area') then
    raise exception '% tiene el rol %; cámbialo desde Gestión de usuarios si debe ser líder de área', e.name, p.rol;
  end if;
  if coalesce(p_correo, '') <> '' and not public.fn_correo_corporativo_valido(p_correo) then
    raise exception 'Escribe un correo corporativo válido (no un correo personal)';
  end if;
  quien := coalesce((select nombre from public.perfiles where user_id = auth.uid()), 'RRHH');
  update public.lideres_reemplazos set resuelto_por = quien where id = r.id;
  update public.perfiles
     set rol = 'lider_area', area_id = r.area_id, emp_id = e.id, nombre = coalesce(nullif(nombre, ''), e.name), activo = true,
         correo_corporativo = case when coalesce(p_correo, '') <> '' then lower(trim(p_correo)) else correo_corporativo end,
         correo_corporativo_at = case when coalesce(p_correo, '') <> '' then now() else correo_corporativo_at end
   where user_id = p.user_id;
  insert into public.notificaciones (id, para_user_id, titulo, mensaje, tipo, ref_tabla, ref_id, vista, creada_por)
  values ('lr-nuevo-' || r.id || '-' || p.user_id, p.user_id, '👤 Ahora eres líder de área',
          'RRHH te asignó como líder de un área. Cierra sesión y vuelve a entrar para ver tus opciones de líder.',
          'info', 'lideres_reemplazos', r.id, 'portal', quien)
  on conflict (id) do nothing;
  return e.name;
end $$;
revoke all on function public.asignar_lider_reemplazo(text, text, text) from public, anon;
grant execute on function public.asignar_lider_reemplazo(text, text, text) to authenticated;

-- Cerrar sin reemplazo (p. ej., el área ya tiene otro líder o se fusionó)
create or replace function public.descartar_reemplazo_lider(p_reemplazo text, p_nota text)
  returns void language plpgsql security definer set search_path = public as
$$
begin
  if not public.fn_lider_gestiona() then raise exception 'Solo RRHH o el Super Admin gestionan los líderes de área'; end if;
  if coalesce(trim(p_nota), '') = '' then raise exception 'Indica por qué no se requiere reemplazo'; end if;
  update public.lideres_reemplazos
     set estado = 'descartado', nota = p_nota, resuelto_at = now(),
         resuelto_por = coalesce((select nombre from public.perfiles where user_id = auth.uid()), 'RRHH')
   where id = p_reemplazo and estado = 'pendiente';
  if not found then raise exception 'La tarea ya no está pendiente'; end if;
end $$;
revoke all on function public.descartar_reemplazo_lider(text, text) from public, anon;
grant execute on function public.descartar_reemplazo_lider(text, text) to authenticated;

-- Limpieza inicial: líderes que hoy están retirados o con la cuenta desactivada
do $$
declare p record;
begin
  for p in
    select pf.user_id, pf.area_id, coalesce(nullif(pf.nombre, ''), e.name) as nom,
           case when coalesce(pf.activo, true) = false then 'cuenta desactivada' else 'colaborador retirado' end as mot
      from public.perfiles pf left join public.empleados e on e.id = pf.emp_id
     where pf.rol = 'lider_area'
       and (coalesce(pf.activo, true) = false
            or (e.id is not null and coalesce(e.status, 'activo') <> 'activo' and not exists (
                  select 1 from public.empleados e2
                   where coalesce(pf.cedula, '') <> '' and regexp_replace(coalesce(e2.cedula, ''), '[^0-9]', '', 'g') = regexp_replace(pf.cedula, '[^0-9]', '', 'g')
                     and coalesce(e2.status, 'activo') = 'activo')))
  loop
    perform public.fn_registrar_reemplazo(p.area_id, p.user_id, p.nom, p.mot);
    update public.perfiles set rol = 'empleado', area_id = null where user_id = p.user_id;
  end loop;
end $$;

-- ═══════════════════════════════════════════════════════════════
-- 3 · TAREAS DELEGADAS Y COMITÉ: Gerencia, RRHH y Super Admin
-- ═══════════════════════════════════════════════════════════════
create or replace function public.fn_delega()
  returns boolean language sql stable security definer set search_path = public as
$$ select coalesce(public.fn_lider_rol() in ('superadmin', 'gerencia', 'lider_rrhh', 'analista_rrhh'), false) $$;

drop policy if exists "deleg_sel" on public.delegaciones;
drop policy if exists "deleg_ins" on public.delegaciones;
drop policy if exists "deleg_upd" on public.delegaciones;
drop policy if exists "deleg_del" on public.delegaciones;
create policy "deleg_sel" on public.delegaciones for select to authenticated
  using (public.fn_delega() or public.fn_sig_puede_gestionar(area_key));
create policy "deleg_ins" on public.delegaciones for insert to authenticated with check (public.fn_delega());
create policy "deleg_upd" on public.delegaciones for update to authenticated
  using (public.fn_delega() or public.fn_sig_puede_gestionar(area_key))
  with check (public.fn_delega() or public.fn_sig_puede_gestionar(area_key));
create policy "deleg_del" on public.delegaciones for delete to authenticated using (public.fn_delega());

create or replace function public.fn_delegacion_control()
  returns trigger language plpgsql security definer set search_path = public as
$$
begin
  if auth.uid() is not null and not public.fn_delega() then
    if new.estado is distinct from old.estado and new.estado not in ('en_progreso', 'cumplida') then
      raise exception 'Solo Gerencia, RRHH o el Super Admin validan o devuelven una tarea delegada';
    end if;
    if new.titulo is distinct from old.titulo or new.descripcion is distinct from old.descripcion
       or new.area_key is distinct from old.area_key or new.prioridad is distinct from old.prioridad
       or new.fecha_limite is distinct from old.fecha_limite or new.observacion is distinct from old.observacion then
      raise exception 'El área solo puede actualizar el estado y su respuesta';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;

-- Avisos: la tarea cumplida también le llega a quien la creó
create or replace function public.fn_delegacion_avisar()
  returns trigger language plpgsql security definer set search_path = public as
$$
declare destino text; tit text; msg text; sufijo text := extract(epoch from clock_timestamp())::bigint::text;
begin
  if tg_op = 'INSERT' then
    destino := new.area_key;
    tit := '📤 Nueva tarea asignada: ' || new.titulo;
    msg := 'Asignada por ' || coalesce(nullif(new.creada_por, ''), 'Gerencia') || ' · prioridad ' || new.prioridad
           || coalesce(' · fecha límite ' || to_char(new.fecha_limite, 'DD/MM/YYYY'), '')
           || coalesce(' · ' || nullif(left(new.descripcion, 120), ''), '');
  elsif new.estado is distinct from old.estado then
    if new.estado = 'cumplida' then
      destino := 'gerencia'; tit := '✅ Tarea cumplida, por validar: ' || new.titulo;
      msg := coalesce(nullif(left(new.respuesta, 160), ''), 'El área marcó la tarea como cumplida.');
      if new.creada_por_id is not null then
        insert into public.notificaciones (id, para_user_id, titulo, mensaje, tipo, ref_tabla, ref_id, vista, creada_por)
        values ('del-' || new.id || '-cumplida-u-' || sufijo, new.creada_por_id, tit, msg, 'delegacion', 'delegaciones', new.id,
                'delegaciones', coalesce(nullif(new.actualizada_por, ''), ''))
        on conflict (id) do nothing;
      end if;
    elsif new.estado = 'validada' then
      destino := new.area_key; tit := '🏁 Tarea validada: ' || new.titulo;
      msg := coalesce(nullif(left(new.observacion, 160), ''), 'La tarea quedó cerrada.');
    elsif new.estado = 'devuelta' then
      destino := new.area_key; tit := '↩️ Tarea devuelta: ' || new.titulo;
      msg := coalesce(nullif(left(new.observacion, 160), ''), 'Revisa las observaciones y vuelve a gestionarla.');
    end if;
  end if;
  if destino is not null then
    insert into public.notificaciones (id, para_rol, titulo, mensaje, tipo, ref_tabla, ref_id, vista, creada_por)
    select 'del-' || new.id || '-' || new.estado || '-' || d || '-' || sufijo, d, tit, msg, 'delegacion', 'delegaciones', new.id,
           'delegaciones', coalesce(nullif(new.actualizada_por, ''), new.creada_por, '')
    from unnest(array[destino]) d
    on conflict (id) do nothing;
  end if;
  return new;
end $$;

-- Comité de Líderes: también lo administra el Analista de RRHH
create or replace function public.fn_comite_admin()
  returns boolean language sql stable security definer set search_path = public as
$$ select coalesce(public.fn_comite_rol() in ('superadmin', 'gerencia', 'lider_rrhh', 'analista_rrhh'), false) $$;

select pg_notify('pgrst', 'reload schema');

-- ─── Verificar ───────────────────────────────────────────────
-- select area_id, lider_saliente_nombre, motivo, estado from public.lideres_reemplazos order by created_at desc;
-- select rol, area_id, nombre, correo_corporativo from public.perfiles where rol = 'lider_area';
