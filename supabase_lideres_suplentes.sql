-- ═══════════════════════════════════════════════════════════════
-- SPECIAL RRHH · LÍDERES POR ÁREA, SUPLENTES Y ENCARGOS
--   · areas_suplentes: suplentes de cada área en orden (1°, 2°…).
--   · Encargo automático: si el líder titular no está (vacaciones
--     aprobadas, incapacidad, permiso de día completo aprobado) o el
--     área quedó sin líder, el primer suplente disponible recibe el
--     acceso de líder de esa área. Cuando el titular regresa (o se
--     asigna uno nuevo) el suplente vuelve a su rol anterior.
--     Cada encargo queda registrado en areas_encargos.
--   · encargos_sincronizar(): se ejecuta al iniciar sesión, al cambiar
--     líderes o suplentes y cada día (pg_cron, 00:05 y 06:00 Bogotá).
-- Requiere: supabase_lideres_area.sql
-- Ejecutar en Supabase → SQL Editor (se puede ejecutar más de una vez).
-- ═══════════════════════════════════════════════════════════════

create or replace function public.fn_fecha(t text)
  returns date language sql immutable as
$$ select case when t ~ '^\d{4}-\d{2}-\d{2}' then left(t, 10)::date end $$;

create or replace function public.fn_hoy_co()
  returns date language sql stable as $$ select (now() at time zone 'America/Bogota')::date $$;

-- ─── Tablas ─────────────────────────────────────────────────
create table if not exists public.areas_suplentes (
  id         text primary key default ('su' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint || substr(md5(random()::text), 1, 4)),
  area_id    text not null,
  user_id    uuid not null references auth.users(id) on delete cascade,
  emp_id     text,
  nombre     text default '',
  orden      int  not null default 1,
  creado_por text default '',
  created_at timestamptz not null default now(),
  unique (area_id, user_id)
);

create table if not exists public.areas_encargos (
  id               text primary key default ('en' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint || substr(md5(random()::text), 1, 4)),
  area_id          text not null,
  suplente_user_id uuid not null,
  suplente_nombre  text default '',
  titular_nombre   text default '',
  motivo           text not null default 'sin_lider',      -- vacaciones · incapacidad · permiso · sin_lider
  desde            date not null default current_date,
  hasta            date,                                   -- fin previsto de la ausencia (null = hasta asignar líder)
  rol_anterior     text,
  area_anterior    text,
  cambia_rol       boolean not null default true,
  estado           text not null default 'activo' check (estado in ('activo', 'finalizado')),
  nota             text default '',
  created_at       timestamptz not null default now(),
  finalizado_at    timestamptz
);
create unique index if not exists areas_encargos_activo_area on public.areas_encargos (area_id) where estado = 'activo';
create index if not exists areas_encargos_suplente on public.areas_encargos (suplente_user_id) where estado = 'activo';

alter table public.areas_suplentes enable row level security;
alter table public.areas_encargos enable row level security;
drop policy if exists asup_sel on public.areas_suplentes;
drop policy if exists aenc_sel on public.areas_encargos;
create policy asup_sel on public.areas_suplentes for select to authenticated
  using (public.fn_lider_gestiona() or coalesce(public.fn_lider_rol() = 'gerencia', false) or user_id = auth.uid());
create policy aenc_sel on public.areas_encargos for select to authenticated
  using (public.fn_lider_gestiona() or coalesce(public.fn_lider_rol() = 'gerencia', false) or suplente_user_id = auth.uid());
-- Sin políticas de escritura: solo cambian por las funciones de abajo

-- ─── Ausencia de una persona en un día ──────────────────────
create or replace function public.fn_ausencia_perfil(p_user uuid, p_dia date default null, out motivo text, out hasta date)
  language plpgsql stable security definer set search_path = public as
$$
declare ids text[]; dia date := coalesce(p_dia, public.fn_hoy_co());
begin
  select array_agg(distinct e.id) into ids
    from public.perfiles p join public.empleados e
      on e.id = p.emp_id or (coalesce(p.cedula, '') <> '' and regexp_replace(coalesce(e.cedula, ''), '[^0-9]', '', 'g') = regexp_replace(p.cedula, '[^0-9]', '', 'g'))
   where p.user_id = p_user;
  if ids is null then return; end if;
  select x.m, x.h into motivo, hasta from (
    select 'vacaciones'::text m, public.fn_fecha(v.fin) h from public.vacaciones v
     where v.emp_id = any (ids) and v.estado = 'aprobado' and public.fn_fecha(v.inicio) <= dia and public.fn_fecha(v.fin) >= dia
    union all
    select 'incapacidad', public.fn_fecha(i.fecha_inicio) + greatest(coalesce(i.dias, 1), 1) - 1 from public.incapacidades i
     where i.emp_id = any (ids) and coalesce(i.status, '') <> 'rechazado'
       and public.fn_fecha(i.fecha_inicio) <= dia and public.fn_fecha(i.fecha_inicio) + greatest(coalesce(i.dias, 1), 1) - 1 >= dia
    union all
    select 'permiso', coalesce(public.fn_fecha(pe.fin), public.fn_fecha(pe.inicio)) from public.permisos pe
     where pe.emp_id = any (ids) and pe.status = 'aprobado' and not coalesce(pe.es_por_horas, false)
       and public.fn_fecha(pe.inicio) <= dia and coalesce(public.fn_fecha(pe.fin), public.fn_fecha(pe.inicio)) >= dia
  ) x order by x.h desc nulls last limit 1;
end $$;

-- ¿El perfil está hoy como encargado (no titular)?
create or replace function public.fn_es_encargado(p_user uuid)
  returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from public.areas_encargos where estado = 'activo' and suplente_user_id = p_user) $$;

-- ─── Sincronización de encargos ─────────────────────────────
create or replace function public.encargos_sincronizar()
  returns int language plpgsql security definer set search_path = public as
$$
declare
  hoy date := public.fn_hoy_co(); n int := 0;
  enc record; ar record; tit record; s record; aus record;
  presentes int; total int; hasta_max date; motivo_enc text; titulares text; eid text;
begin
  perform set_config('sc.encargo', 'on', true);

  -- 1) Cerrar encargos que ya no aplican
  for enc in select * from public.areas_encargos where estado = 'activo' loop
    select count(*) filter (where (public.fn_ausencia_perfil(p.user_id, hoy)).motivo is null) into presentes
      from public.perfiles p
     where p.rol = 'lider_area' and coalesce(p.activo, true) and p.area_id = enc.area_id and p.user_id <> enc.suplente_user_id
       and not public.fn_es_encargado(p.user_id);
    if presentes > 0
       or not exists (select 1 from public.areas_suplentes su where su.area_id = enc.area_id and su.user_id = enc.suplente_user_id)
       or not exists (select 1 from public.perfiles p where p.user_id = enc.suplente_user_id and coalesce(p.activo, true))
       or exists (select 1 from public.perfiles p join public.empleados e on e.id = p.emp_id
                   where p.user_id = enc.suplente_user_id and coalesce(e.status, 'activo') <> 'activo') then
      update public.areas_encargos
         set estado = 'finalizado', finalizado_at = now(),
             nota = case when presentes > 0 then 'El titular retomó el área' else 'El suplente ya no está disponible' end
       where id = enc.id;
      if enc.cambia_rol then
        update public.perfiles set rol = coalesce(enc.rol_anterior, 'empleado'), area_id = enc.area_anterior
         where user_id = enc.suplente_user_id and rol = 'lider_area' and area_id = enc.area_id;
      end if;
      insert into public.notificaciones (id, para_user_id, titulo, mensaje, tipo, ref_tabla, ref_id, vista, creada_por)
      values ('enc-fin-' || enc.id, enc.suplente_user_id, '👥 Terminó tu encargo de líder',
              case when presentes > 0 then 'El líder titular retomó el área.' else 'El encargo se cerró.' end
              || ' Cierra sesión y vuelve a entrar para actualizar tus opciones.', 'info', 'areas_encargos', enc.id, 'portal', 'Sistema')
      on conflict (id) do nothing;
      n := n + 1;
    end if;
  end loop;

  -- 2) Abrir encargos donde haga falta
  for ar in select distinct su.area_id from public.areas_suplentes su loop
    continue when exists (select 1 from public.areas_encargos x where x.estado = 'activo' and x.area_id = ar.area_id);
    presentes := 0; total := 0; hasta_max := null; motivo_enc := null; titulares := null;
    for tit in select p.user_id, coalesce(p.nombre, '') nombre from public.perfiles p
                where p.rol = 'lider_area' and coalesce(p.activo, true) and p.area_id = ar.area_id and not public.fn_es_encargado(p.user_id) loop
      total := total + 1;
      select * into aus from public.fn_ausencia_perfil(tit.user_id, hoy);
      if aus.motivo is null then presentes := presentes + 1;
      else
        motivo_enc := aus.motivo; hasta_max := greatest(coalesce(hasta_max, aus.hasta), aus.hasta);
        titulares := concat_ws(', ', titulares, nullif(tit.nombre, ''));
      end if;
    end loop;
    continue when presentes > 0;
    if total = 0 then motivo_enc := 'sin_lider'; hasta_max := null; end if;

    for s in select su.user_id, su.nombre, p.rol prol, p.area_id parea, coalesce(nullif(p.nombre, ''), su.nombre) pnom
               from public.areas_suplentes su join public.perfiles p on p.user_id = su.user_id
              where su.area_id = ar.area_id and coalesce(p.activo, true)
                and not exists (select 1 from public.perfiles p2 join public.empleados e on e.id = p2.emp_id
                                 where p2.user_id = su.user_id and coalesce(e.status, 'activo') <> 'activo')
              order by su.orden, su.created_at loop
      continue when (public.fn_ausencia_perfil(s.user_id, hoy)).motivo is not null;   -- el suplente también está ausente
      continue when s.prol = 'lider_area';                                          -- ya lidera un área
      insert into public.areas_encargos (area_id, suplente_user_id, suplente_nombre, titular_nombre, motivo, desde, hasta,
                                         rol_anterior, area_anterior, cambia_rol)
      values (ar.area_id, s.user_id, s.pnom, coalesce(titulares, ''), motivo_enc, hoy, hasta_max, s.prol, s.parea, s.prol = 'empleado')
      returning id into eid;
      if s.prol = 'empleado' then
        update public.perfiles set rol = 'lider_area', area_id = ar.area_id where user_id = s.user_id;
      end if;
      insert into public.notificaciones (id, para_user_id, titulo, mensaje, tipo, ref_tabla, ref_id, vista, creada_por)
      values ('enc-ini-' || eid, s.user_id, '👥 Quedas encargado como líder de área',
              case motivo_enc when 'sin_lider' then 'El área no tiene líder titular.' else 'El líder titular está en ' || motivo_enc || coalesce(' hasta el ' || to_char(hasta_max, 'DD/MM/YYYY'), '') || '.' end
              || ' Cierra sesión y vuelve a entrar para ver las opciones de líder.', 'alerta', 'areas_encargos', ar.area_id, 'portal', 'Sistema')
      on conflict (id) do nothing;
      insert into public.notificaciones (id, para_rol, titulo, mensaje, tipo, ref_tabla, ref_id, vista, creada_por)
      values ('enc-rh-' || eid, 'rrhh', '👥 Encargo de líder: ' || s.pnom,
              'Cubre el área ' || ar.area_id || ' (' || replace(motivo_enc, '_', ' ') || ').', 'info', 'areas_encargos', ar.area_id, 'lideres-area', 'Sistema')
      on conflict (id) do nothing;
      n := n + 1;
      exit;
    end loop;
  end loop;

  perform set_config('sc.encargo', 'off', true);
  return n;
end $$;
revoke all on function public.encargos_sincronizar() from public, anon;
grant execute on function public.encargos_sincronizar() to authenticated;

-- ─── Ajustes a los triggers de líderes (supabase_lideres_area.sql) ──
-- Un encargo no resuelve la tarea de reemplazo ni cuenta como líder titular
create or replace function public.fn_perfil_lider_resuelve()
  returns trigger language plpgsql security definer set search_path = public as
$$
begin
  if coalesce(current_setting('sc.encargo', true), '') = 'on' then return new; end if;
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

-- El retiro de un encargado no crea tarea de reemplazo (se cierra su encargo)
create or replace function public.fn_emp_retiro_lider()
  returns trigger language plpgsql security definer set search_path = public as
$$
declare p record;
begin
  if coalesce(new.status, 'activo') = 'activo' or coalesce(old.status, 'activo') <> 'activo' then return new; end if;
  for p in select * from public.perfiles
            where rol = 'lider_area' and not public.fn_es_encargado(user_id)
              and (emp_id = new.id or (coalesce(cedula, '') <> '' and regexp_replace(cedula, '[^0-9]', '', 'g') = regexp_replace(coalesce(new.cedula, ''), '[^0-9]', '', 'g')))
  loop
    perform public.fn_registrar_reemplazo(p.area_id, p.user_id, coalesce(nullif(p.nombre, ''), new.name), 'colaborador ' || coalesce(new.status, 'inactivo'));
    update public.perfiles set rol = 'empleado', area_id = null where user_id = p.user_id;
  end loop;
  perform public.encargos_sincronizar();
  return new;
end $$;

create or replace function public.fn_perfil_lider_control()
  returns trigger language plpgsql security definer set search_path = public as
$$
begin
  if tg_op = 'UPDATE' and old.rol = 'lider_area' and new.rol = 'lider_area' and coalesce(new.activo, true) = false then
    if not public.fn_es_encargado(old.user_id) then
      perform public.fn_registrar_reemplazo(old.area_id, old.user_id, old.nombre, 'cuenta desactivada');
    end if;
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

-- ─── Utilidad: perfil de un colaborador (o error claro) ─────
create or replace function public.fn_perfil_de_empleado(p_emp_id text)
  returns public.perfiles language plpgsql stable security definer set search_path = public as
$$
declare e record; p public.perfiles;
begin
  select * into e from public.empleados where id = p_emp_id;
  if e.id is null then raise exception 'Colaborador no encontrado'; end if;
  if coalesce(e.status, 'activo') <> 'activo' then raise exception '% no está activo', e.name; end if;
  select * into p from public.perfiles
   where emp_id = e.id or (coalesce(cedula, '') <> '' and regexp_replace(cedula, '[^0-9]', '', 'g') = regexp_replace(coalesce(e.cedula, ''), '[^0-9]', '', 'g'))
   order by (emp_id = e.id) desc nulls last limit 1;
  if p.user_id is null then
    raise exception 'SIN_CUENTA: % aún no tiene cuenta de acceso. Créala desde su ficha de empleado y vuelve a intentarlo.', e.name;
  end if;
  return p;
end $$;

-- ─── Asignar / quitar líder titular ─────────────────────────
create or replace function public.asignar_lider_area(p_area text, p_emp_id text, p_correo text default null, p_reemplazar boolean default false)
  returns text language plpgsql security definer set search_path = public as
$$
declare p public.perfiles; nom text; quien text;
begin
  if not public.fn_lider_gestiona() then raise exception 'Solo RRHH o el Super Admin asignan líderes de área'; end if;
  if coalesce(p_area, '') = '' then raise exception 'Elige el área'; end if;
  p := public.fn_perfil_de_empleado(p_emp_id);
  select name into nom from public.empleados where id = p_emp_id;
  if p.rol not in ('empleado', 'lider_area') then
    raise exception '% tiene el rol %; cámbialo desde Gestión de usuarios si debe ser líder de área', nom, p.rol;
  end if;
  if p.rol = 'lider_area' and p.area_id is distinct from p_area and not public.fn_es_encargado(p.user_id) then
    raise exception '% ya es líder titular de otra área (%); quítalo de esa área primero', nom, p.area_id;
  end if;
  if coalesce(p_correo, '') <> '' and not public.fn_correo_corporativo_valido(p_correo) then
    raise exception 'Escribe un correo corporativo válido (no un correo personal)';
  end if;
  quien := coalesce((select nombre from public.perfiles where user_id = auth.uid()), 'RRHH');
  -- Si estaba como encargado, el encargo pasa a ser nombramiento (sin devolver el rol)
  update public.areas_encargos set estado = 'finalizado', finalizado_at = now(), nota = 'Asignado como líder titular'
   where estado = 'activo' and suplente_user_id = p.user_id;
  if p_reemplazar then
    update public.perfiles set rol = 'empleado', area_id = null
     where rol = 'lider_area' and area_id = p_area and user_id <> p.user_id and not public.fn_es_encargado(user_id);
  end if;
  update public.lideres_reemplazos set resuelto_por = quien where area_id = p_area and estado = 'pendiente';
  update public.perfiles
     set rol = 'lider_area', area_id = p_area, emp_id = coalesce(emp_id, p_emp_id), nombre = coalesce(nullif(nombre, ''), nom), activo = true,
         correo_corporativo = case when coalesce(p_correo, '') <> '' then lower(trim(p_correo)) else correo_corporativo end,
         correo_corporativo_at = case when coalesce(p_correo, '') <> '' then now() else correo_corporativo_at end
   where user_id = p.user_id;
  -- si ya tenía ese rol y área el trigger no resuelve la tarea: se cierra aquí
  update public.lideres_reemplazos
     set estado = 'resuelto', nuevo_lider_user_id = p.user_id, nuevo_lider_nombre = nom, resuelto_at = now()
   where area_id = p_area and estado = 'pendiente';
  delete from public.areas_suplentes where area_id = p_area and user_id = p.user_id;   -- un titular no es suplente de su propia área
  insert into public.notificaciones (id, para_user_id, titulo, mensaje, tipo, ref_tabla, ref_id, vista, creada_por)
  values ('lider-' || p_area || '-' || p.user_id || '-' || floor(extract(epoch from now()))::bigint, p.user_id, '👤 Ahora eres líder de área',
          'RRHH te asignó como líder titular de un área. Cierra sesión y vuelve a entrar para ver tus opciones de líder.',
          'info', 'areas_suplentes', p_area, 'portal', quien)
  on conflict (id) do nothing;
  perform public.encargos_sincronizar();
  return nom;
end $$;

create or replace function public.quitar_lider_area(p_user uuid, p_motivo text default 'retirado del cargo')
  returns void language plpgsql security definer set search_path = public as
$$
declare p public.perfiles;
begin
  if not public.fn_lider_gestiona() then raise exception 'Solo RRHH o el Super Admin gestionan los líderes de área'; end if;
  select * into p from public.perfiles where user_id = p_user;
  if p.user_id is null or p.rol <> 'lider_area' then raise exception 'Esta persona no es líder de área'; end if;
  if public.fn_es_encargado(p_user) then raise exception 'Es un encargo temporal: quítalo de los suplentes del área'; end if;
  update public.perfiles set rol = 'empleado', area_id = null where user_id = p_user;
  if not exists (select 1 from public.perfiles where rol = 'lider_area' and area_id = p.area_id and coalesce(activo, true) and not public.fn_es_encargado(user_id)) then
    perform public.fn_registrar_reemplazo(p.area_id, p.user_id, p.nombre, coalesce(nullif(trim(p_motivo), ''), 'retirado del cargo'));
  end if;
  perform public.encargos_sincronizar();
end $$;

-- ─── Suplentes ──────────────────────────────────────────────
create or replace function public.suplente_agregar(p_area text, p_emp_id text, p_orden int default null)
  returns text language plpgsql security definer set search_path = public as
$$
declare p public.perfiles; nom text; ord int;
begin
  if not public.fn_lider_gestiona() then raise exception 'Solo RRHH o el Super Admin asignan suplentes'; end if;
  p := public.fn_perfil_de_empleado(p_emp_id);
  select name into nom from public.empleados where id = p_emp_id;
  if p.rol = 'lider_area' and p.area_id = p_area and not public.fn_es_encargado(p.user_id) then
    raise exception '% ya es líder titular de esta área', nom;
  end if;
  ord := coalesce(p_orden, (select coalesce(max(orden), 0) + 1 from public.areas_suplentes where area_id = p_area));
  insert into public.areas_suplentes (area_id, user_id, emp_id, nombre, orden, creado_por)
  values (p_area, p.user_id, p_emp_id, coalesce(nullif(p.nombre, ''), nom), ord, coalesce((select nombre from public.perfiles where user_id = auth.uid()), ''))
  on conflict (area_id, user_id) do update set orden = excluded.orden;
  insert into public.notificaciones (id, para_user_id, titulo, mensaje, tipo, ref_tabla, ref_id, vista, creada_por)
  values ('sup-' || p_area || '-' || p.user_id, p.user_id, '👥 Eres suplente de líder de área',
          'Si el líder titular no está (vacaciones, incapacidad o permiso), asumirás automáticamente como líder encargado del área.',
          'info', 'areas_suplentes', p_area, 'portal', 'RRHH')
  on conflict (id) do nothing;
  perform public.encargos_sincronizar();
  return nom;
end $$;

create or replace function public.suplente_quitar(p_id text)
  returns void language plpgsql security definer set search_path = public as
$$
begin
  if not public.fn_lider_gestiona() then raise exception 'Solo RRHH o el Super Admin gestionan suplentes'; end if;
  delete from public.areas_suplentes where id = p_id;
  perform public.encargos_sincronizar();   -- si estaba encargado, vuelve a su rol
end $$;

create or replace function public.suplente_orden(p_id text, p_orden int)
  returns void language plpgsql security definer set search_path = public as
$$
begin
  if not public.fn_lider_gestiona() then raise exception 'Solo RRHH o el Super Admin gestionan suplentes'; end if;
  update public.areas_suplentes set orden = greatest(1, p_orden) where id = p_id;
end $$;

-- ─── Vista consolidada para el módulo ───────────────────────
create or replace function public.lideres_por_area()
  returns table (area_id text, tipo text, ref_id text, user_id uuid, emp_id text, nombre text, correo text, orden int,
                 ausencia text, ausencia_hasta date, encargado boolean)
  language plpgsql stable security definer set search_path = public, auth as
$$
begin
  if not (public.fn_lider_gestiona() or coalesce(public.fn_lider_rol() = 'gerencia', false)) then
    raise exception 'Solo RRHH, Gerencia o el Super Admin consultan los líderes por área';
  end if;
  return query
    select p.area_id::text, 'titular'::text, p.user_id::text, p.user_id, p.emp_id::text, coalesce(nullif(p.nombre, ''), u.email::text)::text,
           coalesce(nullif(p.correo_corporativo, ''), u.email::text)::text, 0, a.motivo, a.hasta, false
      from public.perfiles p join auth.users u on u.id = p.user_id
      left join lateral public.fn_ausencia_perfil(p.user_id) a on true
     where p.rol = 'lider_area' and coalesce(p.activo, true) and coalesce(p.area_id, '') <> '' and not public.fn_es_encargado(p.user_id)
    union all
    select s.area_id, 'suplente'::text, s.id, s.user_id, coalesce(s.emp_id, p.emp_id)::text, coalesce(nullif(p.nombre, ''), s.nombre)::text,
           coalesce(nullif(p.correo_corporativo, ''), u.email::text)::text, s.orden, a.motivo, a.hasta,
           exists (select 1 from public.areas_encargos x where x.estado = 'activo' and x.suplente_user_id = s.user_id and x.area_id = s.area_id)
      from public.areas_suplentes s join public.perfiles p on p.user_id = s.user_id join auth.users u on u.id = s.user_id
      left join lateral public.fn_ausencia_perfil(s.user_id) a on true;
end $$;

-- El reemplazo desde la tarea pendiente usa la misma asignación (cierra encargos y sincroniza)
create or replace function public.asignar_lider_reemplazo(p_reemplazo text, p_emp_id text, p_correo text default null)
  returns text language plpgsql security definer set search_path = public as
$$
declare r record;
begin
  if not public.fn_lider_gestiona() then raise exception 'Solo RRHH o el Super Admin eligen líderes de área'; end if;
  select * into r from public.lideres_reemplazos where id = p_reemplazo;
  if r.id is null or r.estado <> 'pendiente' then raise exception 'La tarea ya no está pendiente'; end if;
  return public.asignar_lider_area(r.area_id, p_emp_id, p_correo, false);
end $$;

do $$ declare f text; begin
  foreach f in array array['asignar_lider_area(text, text, text, boolean)', 'quitar_lider_area(uuid, text)', 'suplente_agregar(text, text, int)',
                           'suplente_quitar(text)', 'suplente_orden(text, int)', 'lideres_por_area()', 'asignar_lider_reemplazo(text, text, text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ─── Revisión diaria (00:05 y 06:00 hora Colombia) ──────────
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'sc-encargos-lideres';
    perform cron.schedule('sc-encargos-lideres', '5 5,11 * * *', 'select public.encargos_sincronizar()');
  end if;
end $$;

select pg_notify('pgrst', 'reload schema');

-- ─── Verificar ───────────────────────────────────────────────
-- select * from public.lideres_por_area() order by area_id, tipo, orden;   (como RRHH)
-- select area_id, suplente_nombre, motivo, desde, hasta, estado from public.areas_encargos order by created_at desc;
