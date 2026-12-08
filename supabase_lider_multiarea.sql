-- ═══════════════════════════════════════════════════════════════
-- SPECIAL RRHH · LÍDER DE VARIAS ÁREAS
--   · lideres_areas: las áreas que lidera cada persona, como titular o
--     como encargado (suplente cubriendo al titular). Una persona puede
--     ser titular de 2 o más áreas y quedar encargada de varias a la vez.
--   · perfiles.area_id queda como "área principal" (compatibilidad); el
--     acceso se calcula con todas sus áreas (fn_mis_areas).
--   · Los suplentes siguen siendo por área: cada área tiene los suyos y,
--     si su titular no está, entra el primer suplente disponible de ESA
--     área, aunque ya lidere otra.
--   · Ajusta permisos (RLS): empleados, permisos, vacaciones,
--     incapacidades, disciplinarios, horarios, bodega, notificaciones,
--     SIG / Comité y PESV ven todas las áreas del líder.
-- Requiere: supabase_lideres_area.sql y supabase_lideres_suplentes.sql
-- Ejecutar en Supabase → SQL Editor (se puede ejecutar más de una vez).
-- ═══════════════════════════════════════════════════════════════

create table if not exists public.lideres_areas (
  user_id    uuid not null references auth.users(id) on delete cascade,
  area_id    text not null,
  tipo       text not null default 'titular' check (tipo in ('titular', 'encargo')),
  encargo_id text,
  creado_por text default '',
  created_at timestamptz not null default now(),
  primary key (user_id, area_id)
);
create index if not exists lideres_areas_area on public.lideres_areas (area_id, tipo);

alter table public.lideres_areas enable row level security;
drop policy if exists la_sel on public.lideres_areas;
create policy la_sel on public.lideres_areas for select to authenticated
  using (user_id = auth.uid() or public.fn_lider_gestiona() or coalesce(public.fn_lider_rol() = 'gerencia', false));
-- Sin políticas de escritura: solo cambia por las funciones de abajo

-- Datos actuales: cada líder queda como titular de su área
insert into public.lideres_areas (user_id, area_id, tipo, creado_por)
select p.user_id, p.area_id::text, 'titular', 'Migración'
  from public.perfiles p
 where p.rol = 'lider_area' and coalesce(p.activo, true) and coalesce(p.area_id, '') <> ''
   and not exists (select 1 from public.areas_encargos x where x.estado = 'activo' and x.suplente_user_id = p.user_id and x.area_id = p.area_id)
on conflict (user_id, area_id) do nothing;
insert into public.lideres_areas (user_id, area_id, tipo, encargo_id, creado_por)
select x.suplente_user_id, x.area_id, 'encargo', x.id, 'Migración'
  from public.areas_encargos x join public.perfiles p on p.user_id = x.suplente_user_id
 where x.estado = 'activo' and p.rol = 'lider_area'
on conflict (user_id, area_id) do nothing;

-- ─── Áreas del usuario actual ───────────────────────────────
create or replace function public.fn_mis_areas()
  returns setof text language sql stable security definer set search_path = public as
$$
  select la.area_id from public.lideres_areas la join public.perfiles p on p.user_id = la.user_id
   where la.user_id = auth.uid() and p.rol = 'lider_area' and coalesce(p.activo, true)
  union
  select p.area_id::text from public.perfiles p
   where p.user_id = auth.uid() and p.rol = 'lider_area' and coalesce(p.activo, true) and coalesce(p.area_id, '') <> ''
$$;

create or replace function public.fn_es_mi_area(p_area text)
  returns boolean language sql stable security definer set search_path = public as
$$ select coalesce(p_area, '') <> '' and exists (select 1 from public.fn_mis_areas() a where a = p_area) $$;

create or replace function public.fn_emp_en_mi_area(p_emp_id text)
  returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from public.empleados e where e.id = p_emp_id and public.fn_es_mi_area(e.area_id::text)) $$;

create or replace function public.fn_sig_puede_gestionar(k text)
  returns boolean language sql stable security definer set search_path = public as
$$
  select coalesce(case public.fn_sig_rol()
    when 'superadmin'    then true
    when 'analista_rrhh' then k = 'rrhh'
    when 'lider_rrhh'    then k = 'rrhh'
    when 'lider_area'    then k like 'area-%' and public.fn_es_mi_area(substr(k, 6))
    else false end, false)
$$;

create or replace function public.fn_pesv_puede_editar()
  returns boolean language sql stable security definer set search_path = public as
$$
  select coalesce(public.fn_sig_rol() in ('superadmin', 'analista_rrhh', 'lider_rrhh'), false)
      or coalesce(public.fn_sig_rol() = 'lider_area' and public.fn_es_mi_area('14'), false)
$$;

grant execute on function public.fn_mis_areas() to authenticated;
grant execute on function public.fn_es_mi_area(text) to authenticated;

-- ─── Reglas de acceso que comparaban con UNA sola área ──────
-- (empleados, bodega HSEQ y notificaciones por área): se reescriben
-- conservando su texto y cambiando solo la comparación de área.
do $$
declare r record; q text; w text; sql text;
begin
  for r in select * from pg_policies
            where schemaname = 'public' and tablename in ('empleados', 'bodega', 'notificaciones')
              and coalesce(qual, '') || coalesce(with_check, '') ~ 'fn_area\(\)|fn_sig_area\(\)'
  loop
    q := r.qual; w := r.with_check;
    q := regexp_replace(q, '\(area_id\)::text = fn_area\(\)', 'fn_es_mi_area((area_id)::text)', 'g');
    q := regexp_replace(q, '(fn_area|fn_sig_area)\(\) = ''14''::text', 'fn_es_mi_area(''14''::text)', 'g');
    q := regexp_replace(q, 'para_rol = \(''area-''::text \|\| fn_sig_area\(\)\)', 'fn_es_mi_area(substr(para_rol, 6))', 'g');
    w := regexp_replace(w, '\(area_id\)::text = fn_area\(\)', 'fn_es_mi_area((area_id)::text)', 'g');
    w := regexp_replace(w, '(fn_area|fn_sig_area)\(\) = ''14''::text', 'fn_es_mi_area(''14''::text)', 'g');
    w := regexp_replace(w, 'para_rol = \(''area-''::text \|\| fn_sig_area\(\)\)', 'fn_es_mi_area(substr(para_rol, 6))', 'g');
    if coalesce(q, '') || coalesce(w, '') ~ 'fn_area\(\)|fn_sig_area\(\)' then
      raise exception 'La política %.% tiene una comparación de área no prevista: %', r.tablename, r.policyname, coalesce(q, w);
    end if;
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
    sql := format('create policy %I on public.%I as %s for %s to %s', r.policyname, r.tablename, r.permissive, r.cmd,
                  (select string_agg(case when x = 'public' then 'public' else quote_ident(x) end, ', ') from unnest(r.roles) x));
    if q is not null then sql := sql || ' using (' || q || ')'; end if;
    if w is not null then sql := sql || ' with check (' || w || ')'; end if;
    execute sql;
  end loop;
end $$;

-- ─── Recalcular rol y área principal de una persona ─────────
create or replace function public.fn_lider_recalcular(p_user uuid)
  returns void language plpgsql security definer set search_path = public as
$$
declare p public.perfiles; prim text; prev text := current_setting('sc.multi', true);
begin
  select * into p from public.perfiles where user_id = p_user;
  if p.user_id is null then return; end if;
  perform set_config('sc.multi', 'on', true);
  if exists (select 1 from public.lideres_areas where user_id = p_user) then
    if p.rol in ('empleado', 'lider_area') and coalesce(p.activo, true) then
      select area_id into prim from public.lideres_areas where user_id = p_user
       order by (tipo = 'titular') desc, (area_id = p.area_id) desc, created_at limit 1;
      update public.perfiles set rol = 'lider_area', area_id = prim
       where user_id = p_user and (rol is distinct from 'lider_area' or area_id is distinct from prim);
    end if;
  elsif p.rol = 'lider_area' then
    update public.perfiles set rol = 'empleado', area_id = null where user_id = p_user;
  end if;
  perform set_config('sc.multi', coalesce(prev, ''), true);
end $$;

-- ─── Agregar un área como titular ───────────────────────────
create or replace function public.fn_lider_agregar_titular(p_user uuid, p_area text, p_por text)
  returns void language plpgsql security definer set search_path = public as
$$
declare nom text;
begin
  select coalesce(nullif(nombre, ''), '') into nom from public.perfiles where user_id = p_user;
  -- si estaba encargado de esa área, el encargo pasa a ser nombramiento
  update public.areas_encargos set estado = 'finalizado', finalizado_at = now(), nota = 'Asignado como líder titular'
   where estado = 'activo' and suplente_user_id = p_user and area_id = p_area;
  insert into public.lideres_areas (user_id, area_id, tipo, creado_por) values (p_user, p_area, 'titular', coalesce(p_por, ''))
  on conflict (user_id, area_id) do update set tipo = 'titular', encargo_id = null, creado_por = excluded.creado_por, created_at = now();
  delete from public.areas_suplentes where area_id = p_area and user_id = p_user;   -- un titular no es suplente de su propia área
  update public.lideres_reemplazos
     set estado = 'resuelto', nuevo_lider_user_id = p_user, nuevo_lider_nombre = nom, resuelto_at = now(),
         resuelto_por = coalesce(nullif(resuelto_por, ''), p_por, 'Sistema')
   where area_id = p_area and estado = 'pendiente';
end $$;

-- ─── Quitar áreas (una o todas) ─────────────────────────────
-- Si un área queda sin titular se crea la tarea de reemplazo.
create or replace function public.fn_lider_salir(p_user uuid, p_area text, p_nombre text, p_motivo text)
  returns void language plpgsql security definer set search_path = public as
$$
declare r record;
begin
  for r in delete from public.lideres_areas where user_id = p_user and (p_area is null or area_id = p_area) returning * loop
    if r.tipo = 'titular' then
      if not exists (select 1 from public.lideres_areas la join public.perfiles p on p.user_id = la.user_id
                      where la.area_id = r.area_id and la.tipo = 'titular' and coalesce(p.activo, true)) then
        perform public.fn_registrar_reemplazo(r.area_id, p_user, p_nombre, p_motivo);
      end if;
    else
      update public.areas_encargos set estado = 'finalizado', finalizado_at = now(), nota = 'Dejó de ser líder: ' || coalesce(p_motivo, '')
       where estado = 'activo' and suplente_user_id = p_user and area_id = r.area_id;
    end if;
  end loop;
  perform public.fn_lider_recalcular(p_user);
end $$;

-- ─── Cambios hechos desde Gestión de usuarios (perfiles) ────
create or replace function public.fn_perfil_lider_control()
  returns trigger language plpgsql security definer set search_path = public as
$$
begin
  if tg_op = 'UPDATE' and old.rol = 'lider_area' and new.rol = 'lider_area' and coalesce(new.activo, true) = false then
    new.rol := 'empleado'; new.area_id := null;   -- la tarea de reemplazo la crea fn_perfil_lider_resuelve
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

-- AFTER: sincroniza lideres_areas cuando el rol o el área se cambian a mano
create or replace function public.fn_perfil_lider_resuelve()
  returns trigger language plpgsql security definer set search_path = public as
$$
declare quien text;
begin
  if coalesce(current_setting('sc.multi', true), '') = 'on' or coalesce(current_setting('sc.encargo', true), '') = 'on' then return new; end if;
  quien := coalesce((select nombre from public.perfiles where user_id = auth.uid()), 'Gestión de usuarios');
  -- Dejó de ser líder (cambio de rol o cuenta desactivada): sale de todas sus áreas
  if tg_op = 'UPDATE' and old.rol = 'lider_area' and (new.rol is distinct from 'lider_area' or not coalesce(new.activo, true)) then
    perform public.fn_lider_salir(new.user_id, null, coalesce(nullif(old.nombre, ''), new.nombre),
                                  case when not coalesce(new.activo, true) then 'cuenta desactivada' else 'cambio de rol' end);
    perform public.encargos_sincronizar();
    return new;
  end if;
  if new.rol = 'lider_area' and coalesce(new.activo, true) and coalesce(new.area_id, '') <> ''
     and (tg_op = 'INSERT' or old.rol is distinct from new.rol or old.area_id is distinct from new.area_id or old.activo is distinct from new.activo) then
    perform public.fn_lider_agregar_titular(new.user_id, new.area_id, quien);
    -- Cambio del área principal a mano: toma la nueva y deja la anterior
    if tg_op = 'UPDATE' and old.rol = 'lider_area' and coalesce(old.area_id, '') <> '' and old.area_id is distinct from new.area_id
       and exists (select 1 from public.lideres_areas where user_id = new.user_id and area_id = old.area_id and tipo = 'titular') then
      perform set_config('sc.multi', 'on', true);
      perform public.fn_lider_salir(new.user_id, old.area_id, new.nombre, 'cambio de área');
      perform set_config('sc.multi', '', true);
    end if;
    perform public.encargos_sincronizar();
  end if;
  return new;
end $$;

-- ─── Retiro del colaborador ─────────────────────────────────
create or replace function public.fn_emp_retiro_lider()
  returns trigger language plpgsql security definer set search_path = public as
$$
declare p record;
begin
  if coalesce(new.status, 'activo') = 'activo' or coalesce(old.status, 'activo') <> 'activo' then return new; end if;
  for p in select * from public.perfiles
            where exists (select 1 from public.lideres_areas la where la.user_id = perfiles.user_id)
              and (emp_id = new.id or (coalesce(cedula, '') <> '' and regexp_replace(cedula, '[^0-9]', '', 'g') = regexp_replace(coalesce(new.cedula, ''), '[^0-9]', '', 'g')))
  loop
    perform public.fn_lider_salir(p.user_id, null, coalesce(nullif(p.nombre, ''), new.name), 'colaborador ' || coalesce(new.status, 'inactivo'));
  end loop;
  -- líderes sin fila en lideres_areas (datos antiguos)
  for p in select * from public.perfiles
            where rol = 'lider_area'
              and (emp_id = new.id or (coalesce(cedula, '') <> '' and regexp_replace(cedula, '[^0-9]', '', 'g') = regexp_replace(coalesce(new.cedula, ''), '[^0-9]', '', 'g')))
  loop
    perform public.fn_registrar_reemplazo(p.area_id, p.user_id, coalesce(nullif(p.nombre, ''), new.name), 'colaborador ' || coalesce(new.status, 'inactivo'));
    perform set_config('sc.multi', 'on', true);
    update public.perfiles set rol = 'empleado', area_id = null where user_id = p.user_id;
    perform set_config('sc.multi', '', true);
  end loop;
  perform public.encargos_sincronizar();
  return new;
end $$;

-- ¿Es titular de esa área?
create or replace function public.fn_es_titular(p_user uuid, p_area text)
  returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from public.lideres_areas where user_id = p_user and area_id = p_area and tipo = 'titular') $$;

-- ─── Encargos por área (una persona puede cubrir varias) ────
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
    select count(*) filter (where (public.fn_ausencia_perfil(la.user_id, hoy)).motivo is null) into presentes
      from public.lideres_areas la join public.perfiles p on p.user_id = la.user_id
     where la.area_id = enc.area_id and la.tipo = 'titular' and p.rol = 'lider_area' and coalesce(p.activo, true)
       and la.user_id <> enc.suplente_user_id;
    if presentes > 0
       or public.fn_es_titular(enc.suplente_user_id, enc.area_id)
       or not exists (select 1 from public.areas_suplentes su where su.area_id = enc.area_id and su.user_id = enc.suplente_user_id)
       or not exists (select 1 from public.perfiles p where p.user_id = enc.suplente_user_id and coalesce(p.activo, true))
       or exists (select 1 from public.perfiles p join public.empleados e on e.id = p.emp_id
                   where p.user_id = enc.suplente_user_id and coalesce(e.status, 'activo') <> 'activo') then
      update public.areas_encargos
         set estado = 'finalizado', finalizado_at = now(),
             nota = case when presentes > 0 then 'El titular retomó el área'
                         when public.fn_es_titular(enc.suplente_user_id, enc.area_id) then 'Asignado como líder titular'
                         else 'El suplente ya no está disponible' end
       where id = enc.id;
      delete from public.lideres_areas where user_id = enc.suplente_user_id and area_id = enc.area_id and tipo = 'encargo';
      perform public.fn_lider_recalcular(enc.suplente_user_id);
      insert into public.notificaciones (id, para_user_id, titulo, mensaje, tipo, ref_tabla, ref_id, vista, creada_por)
      values ('enc-fin-' || enc.id, enc.suplente_user_id, '👥 Terminó tu encargo de líder',
              case when presentes > 0 then 'El líder titular retomó el área.' else 'El encargo se cerró.' end
              || ' Cierra sesión y vuelve a entrar para actualizar tus opciones.', 'info', 'areas_encargos', enc.id, 'portal', 'Sistema')
      on conflict (id) do nothing;
      n := n + 1;
    end if;
  end loop;

  -- 2) Abrir encargos donde haga falta (cada área con sus propios suplentes)
  for ar in select distinct su.area_id from public.areas_suplentes su loop
    continue when exists (select 1 from public.areas_encargos x where x.estado = 'activo' and x.area_id = ar.area_id);
    presentes := 0; total := 0; hasta_max := null; motivo_enc := null; titulares := null;
    for tit in select la.user_id, coalesce(p.nombre, '') nombre
                 from public.lideres_areas la join public.perfiles p on p.user_id = la.user_id
                where la.area_id = ar.area_id and la.tipo = 'titular' and p.rol = 'lider_area' and coalesce(p.activo, true) loop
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
                and not public.fn_es_titular(su.user_id, ar.area_id)
                and not exists (select 1 from public.perfiles p2 join public.empleados e on e.id = p2.emp_id
                                 where p2.user_id = su.user_id and coalesce(e.status, 'activo') <> 'activo')
              order by su.orden, su.created_at loop
      continue when (public.fn_ausencia_perfil(s.user_id, hoy)).motivo is not null;   -- el suplente también está ausente
      insert into public.areas_encargos (area_id, suplente_user_id, suplente_nombre, titular_nombre, motivo, desde, hasta,
                                         rol_anterior, area_anterior, cambia_rol)
      values (ar.area_id, s.user_id, s.pnom, coalesce(titulares, ''), motivo_enc, hoy, hasta_max, s.prol, s.parea, s.prol in ('empleado', 'lider_area'))
      returning id into eid;
      if s.prol in ('empleado', 'lider_area') then
        insert into public.lideres_areas (user_id, area_id, tipo, encargo_id, creado_por)
        values (s.user_id, ar.area_id, 'encargo', eid, 'Encargo automático')
        on conflict (user_id, area_id) do nothing;
        perform public.fn_lider_recalcular(s.user_id);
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

-- ─── Asignar / quitar líder titular ─────────────────────────
create or replace function public.asignar_lider_area(p_area text, p_emp_id text, p_correo text default null, p_reemplazar boolean default false)
  returns text language plpgsql security definer set search_path = public as
$$
declare p public.perfiles; nom text; quien text; o record;
begin
  if not public.fn_lider_gestiona() then raise exception 'Solo RRHH o el Super Admin asignan líderes de área'; end if;
  if coalesce(p_area, '') = '' then raise exception 'Elige el área'; end if;
  p := public.fn_perfil_de_empleado(p_emp_id);
  select name into nom from public.empleados where id = p_emp_id;
  if p.rol not in ('empleado', 'lider_area') then
    raise exception '% tiene el rol %; cámbialo desde Gestión de usuarios si debe ser líder de área', nom, p.rol;
  end if;
  if coalesce(p_correo, '') <> '' and not public.fn_correo_corporativo_valido(p_correo) then
    raise exception 'Escribe un correo corporativo válido (no un correo personal)';
  end if;
  quien := coalesce((select nombre from public.perfiles where user_id = auth.uid()), 'RRHH');
  perform set_config('sc.multi', 'on', true);
  if p_reemplazar then
    for o in select la.user_id from public.lideres_areas la where la.area_id = p_area and la.tipo = 'titular' and la.user_id <> p.user_id loop
      delete from public.lideres_areas where user_id = o.user_id and area_id = p_area;
      perform public.fn_lider_recalcular(o.user_id);
    end loop;
  end if;
  update public.perfiles
     set emp_id = coalesce(emp_id, p_emp_id), nombre = coalesce(nullif(nombre, ''), nom), activo = true,
         correo_corporativo = case when coalesce(p_correo, '') <> '' then lower(trim(p_correo)) else correo_corporativo end,
         correo_corporativo_at = case when coalesce(p_correo, '') <> '' then now() else correo_corporativo_at end
   where user_id = p.user_id;
  perform public.fn_lider_agregar_titular(p.user_id, p_area, quien);
  perform public.fn_lider_recalcular(p.user_id);
  perform set_config('sc.multi', '', true);
  insert into public.notificaciones (id, para_user_id, titulo, mensaje, tipo, ref_tabla, ref_id, vista, creada_por)
  values ('lider-' || p_area || '-' || p.user_id || '-' || floor(extract(epoch from now()))::bigint, p.user_id, '👤 Ahora eres líder de área',
          'RRHH te asignó como líder titular de un área. Cierra sesión y vuelve a entrar para ver tus opciones de líder.',
          'info', 'areas_suplentes', p_area, 'portal', quien)
  on conflict (id) do nothing;
  perform public.encargos_sincronizar();
  return nom;
end $$;

-- Ahora recibe el área: una persona puede dejar un área y seguir liderando las demás
drop function if exists public.quitar_lider_area(uuid, text);
create or replace function public.quitar_lider_area(p_user uuid, p_motivo text default 'retirado del cargo', p_area text default null)
  returns void language plpgsql security definer set search_path = public as
$$
declare p public.perfiles;
begin
  if not public.fn_lider_gestiona() then raise exception 'Solo RRHH o el Super Admin gestionan los líderes de área'; end if;
  select * into p from public.perfiles where user_id = p_user;
  if p.user_id is null or not exists (select 1 from public.lideres_areas where user_id = p_user and tipo = 'titular' and (p_area is null or area_id = p_area)) then
    if exists (select 1 from public.lideres_areas where user_id = p_user and tipo = 'encargo' and (p_area is null or area_id = p_area)) then
      raise exception 'Es un encargo temporal: quítalo de los suplentes del área';
    end if;
    raise exception 'Esta persona no es líder titular de esa área';
  end if;
  perform set_config('sc.multi', 'on', true);
  -- solo sus áreas como titular; los encargos siguen su curso
  if p_area is null then
    perform public.fn_lider_salir(p_user, la.area_id, p.nombre, coalesce(nullif(trim(p_motivo), ''), 'retirado del cargo'))
       from public.lideres_areas la where la.user_id = p_user and la.tipo = 'titular';
  else
    perform public.fn_lider_salir(p_user, p_area, p.nombre, coalesce(nullif(trim(p_motivo), ''), 'retirado del cargo'));
  end if;
  perform set_config('sc.multi', '', true);
  perform public.encargos_sincronizar();
end $$;

create or replace function public.suplente_agregar(p_area text, p_emp_id text, p_orden int default null)
  returns text language plpgsql security definer set search_path = public as
$$
declare p public.perfiles; nom text; ord int;
begin
  if not public.fn_lider_gestiona() then raise exception 'Solo RRHH o el Super Admin asignan suplentes'; end if;
  p := public.fn_perfil_de_empleado(p_emp_id);
  select name into nom from public.empleados where id = p_emp_id;
  if public.fn_es_titular(p.user_id, p_area) then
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
    select la.area_id, 'titular'::text, la.user_id::text, la.user_id, p.emp_id::text, coalesce(nullif(p.nombre, ''), u.email::text)::text,
           coalesce(nullif(p.correo_corporativo, ''), u.email::text)::text, 0, a.motivo, a.hasta, false
      from public.lideres_areas la join public.perfiles p on p.user_id = la.user_id join auth.users u on u.id = la.user_id
      left join lateral public.fn_ausencia_perfil(la.user_id) a on true
     where la.tipo = 'titular' and p.rol = 'lider_area' and coalesce(p.activo, true)
    union all
    select s.area_id, 'suplente'::text, s.id, s.user_id, coalesce(s.emp_id, p.emp_id)::text, coalesce(nullif(p.nombre, ''), s.nombre)::text,
           coalesce(nullif(p.correo_corporativo, ''), u.email::text)::text, s.orden, a.motivo, a.hasta,
           exists (select 1 from public.areas_encargos x where x.estado = 'activo' and x.suplente_user_id = s.user_id and x.area_id = s.area_id)
      from public.areas_suplentes s join public.perfiles p on p.user_id = s.user_id join auth.users u on u.id = s.user_id
      left join lateral public.fn_ausencia_perfil(s.user_id) a on true;
end $$;

-- ─── Comité de Líderes: cada líder con todas sus áreas ──────
drop function if exists public.comite_lideres();
create function public.comite_lideres()
  returns table (user_id uuid, nombre text, email text, rol text, area_id text, correo_corporativo boolean, areas text[])
  language plpgsql stable security definer set search_path = public, auth as
$$
begin
  if not public.fn_comite_miembro() then
    raise exception 'Solo los miembros del Comité de Líderes pueden consultar esta lista';
  end if;
  return query
    select p.user_id, coalesce(nullif(p.nombre, ''), u.email::text)::text,
           coalesce(nullif(p.correo_corporativo, ''), u.email::text)::text, p.rol::text, p.area_id::text,
           coalesce(p.correo_corporativo, '') <> '',
           coalesce((select array_agg(la.area_id order by la.tipo desc, la.created_at) from public.lideres_areas la where la.user_id = p.user_id),
                    case when coalesce(p.area_id, '') <> '' then array[p.area_id::text] else array[]::text[] end)
      from public.perfiles p join auth.users u on u.id = p.user_id
     where coalesce(p.activo, true) and p.rol in ('gerencia', 'lider_rrhh', 'lider_area')
     order by case p.rol when 'gerencia' then 0 when 'lider_rrhh' then 1 else 2 end, 2;
end $$;

-- Las áreas propias (para la app): titular / encargo
create or replace function public.mis_areas_lider()
  returns table (area_id text, tipo text)
  language sql stable security definer set search_path = public as
$$ select la.area_id, la.tipo from public.lideres_areas la join public.perfiles p on p.user_id = la.user_id
    where la.user_id = auth.uid() and p.rol = 'lider_area' and coalesce(p.activo, true)
    order by la.tipo desc, (la.area_id = p.area_id) desc, la.created_at $$;

do $$ declare f text; begin
  foreach f in array array['asignar_lider_area(text, text, text, boolean)', 'quitar_lider_area(uuid, text, text)', 'suplente_agregar(text, text, int)',
                           'lideres_por_area()', 'comite_lideres()', 'mis_areas_lider()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['fn_lider_recalcular(uuid)', 'fn_lider_agregar_titular(uuid, text, text)', 'fn_lider_salir(uuid, text, text, text)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
end $$;

select pg_notify('pgrst', 'reload schema');

-- ─── Verificar ───────────────────────────────────────────────
-- select p.nombre, la.area_id, la.tipo from public.lideres_areas la join public.perfiles p using (user_id) order by 1, 2;
