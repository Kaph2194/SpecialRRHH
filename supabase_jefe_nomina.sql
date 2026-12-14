-- ═══════════════════════════════════════════════════════════════
-- SPECIAL RRHH · JEFE INMEDIATO, JORNADA/HORARIO Y NÓMINA CONFIDENCIAL
--   · Jefe inmediato automático: el líder titular de su área.
--     Si el colaborador es líder de área, su jefe es la Gerente General
--     o el CEO (RRHH elige cuál; por defecto la Gerente General).
--     La Gerente General reporta al CEO; el CEO no tiene jefe.
--   · Jornada (Por turnos / Lunes a viernes / Lunes a sábado) + horario.
--   · empleados_nomina: bonos no salariales y valores de nómina.
--     NO la ve el colaborador ni el líder de área (solo RRHH, Gerencia,
--     Jurídica y Super Admin).
-- ═══════════════════════════════════════════════════════════════

alter table public.empleados add column if not exists horario text;

-- ─── Jefe inmediato ──────────────────────────────────────────
create or replace function public.fn_jefe_inmediato_calc(p_emp text, p_area text, p_cargo text, p_actual text)
returns text language plpgsql stable security definer set search_path = public as
$$
declare v_ger text; v_ceo text; v_lider text; v_act text := upper(trim(coalesce(p_actual, '')));
begin
  select name into v_ceo from empleados where status <> 'retirado' and lower(trim(cargo)) = 'ceo' order by fecha_ingreso limit 1;
  select name into v_ger from empleados where status <> 'retirado' and lower(trim(cargo)) = 'gerente general' order by fecha_ingreso limit 1;
  if lower(trim(coalesce(p_cargo, ''))) = 'ceo' then return null; end if;
  if lower(trim(coalesce(p_cargo, ''))) = 'gerente general' then return v_ceo; end if;
  -- Líder titular de algún área: reporta a Gerencia (CEO o Gerente General)
  if exists (select 1 from lideres_areas la join perfiles p on p.user_id = la.user_id
              where p.emp_id = p_emp and la.tipo = 'titular') then
    if v_ceo is not null and (v_act = upper(v_ceo) or v_act in ('EMIRO ROA', 'EMIRO ROA ARGUELLO')) then return v_ceo; end if;
    if v_ger is not null and (v_act = upper(v_ger) or v_act in ('LUISA BERNAL', 'LUISA MARIA BERNAL', 'LUISA MARÍA BERNAL')) then return v_ger; end if;
    return coalesce(v_ger, v_ceo);
  end if;
  -- Colaborador: el líder titular de su área
  select coalesce(e.name, p.nombre) into v_lider
    from lideres_areas la join perfiles p on p.user_id = la.user_id
    left join empleados e on e.id = p.emp_id
   where la.tipo = 'titular' and la.area_id = p_area
     and coalesce(e.status, 'activo') <> 'retirado' and p.emp_id is distinct from p_emp
   order by la.created_at limit 1;
  return coalesce(v_lider, v_ger, v_ceo);
end $$;
revoke all on function public.fn_jefe_inmediato_calc(text, text, text, text) from public, anon;

create or replace function public.fn_emp_jefe() returns trigger
language plpgsql security definer set search_path = public as
$$
begin
  if new.status is distinct from 'retirado' then
    new.jefe_inmediato := public.fn_jefe_inmediato_calc(new.id, new.area_id::text, new.cargo, new.jefe_inmediato);
  end if;
  return new;
end $$;
-- Se llama "trg_emp_jefe" para correr DESPUÉS de trg_emp_campos_control (orden alfabético)
drop trigger if exists trg_emp_jefe on public.empleados;
create trigger trg_emp_jefe before insert or update on public.empleados
  for each row execute function public.fn_emp_jefe();

-- Cuando cambian los líderes de área, se recalcula el jefe de todos
create or replace function public.fn_sincronizar_jefes() returns integer
language plpgsql security definer set search_path = public as
$$
declare n integer;
begin
  update empleados e set jefe_inmediato = public.fn_jefe_inmediato_calc(e.id, e.area_id::text, e.cargo, e.jefe_inmediato)
   where e.status is distinct from 'retirado'
     and e.jefe_inmediato is distinct from public.fn_jefe_inmediato_calc(e.id, e.area_id::text, e.cargo, e.jefe_inmediato);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.fn_sincronizar_jefes() from public, anon;
grant execute on function public.fn_sincronizar_jefes() to authenticated;

create or replace function public.fn_lideres_sync_jefes() returns trigger
language plpgsql security definer set search_path = public as
$$
begin
  begin perform public.fn_sincronizar_jefes();
  exception when others then raise warning 'No se pudo recalcular jefes: %', sqlerrm; end;
  return null;
end $$;
drop trigger if exists trg_lideres_sync_jefes on public.lideres_areas;
create trigger trg_lideres_sync_jefes after insert or update or delete on public.lideres_areas
  for each statement execute function public.fn_lideres_sync_jefes();

-- Para el editor de la ficha: ¿es líder? y las dos opciones de Gerencia
create or replace function public.jefe_inmediato_opciones(p_emp text) returns jsonb
language plpgsql stable security definer set search_path = public as
$$
declare v_ger text; v_ceo text; e record;
begin
  if not public.fn_lee_todo() then raise exception 'Sin permiso'; end if;
  select * into e from empleados where id = p_emp;
  select name into v_ceo from empleados where status <> 'retirado' and lower(trim(cargo)) = 'ceo' order by fecha_ingreso limit 1;
  select name into v_ger from empleados where status <> 'retirado' and lower(trim(cargo)) = 'gerente general' order by fecha_ingreso limit 1;
  return jsonb_build_object(
    'es_lider', exists (select 1 from lideres_areas la join perfiles p on p.user_id = la.user_id where p.emp_id = p_emp and la.tipo = 'titular'),
    'es_gerencia', lower(trim(coalesce(e.cargo, ''))) in ('ceo', 'gerente general'),
    'gerente', v_ger, 'ceo', v_ceo,
    'jefe', public.fn_jefe_inmediato_calc(e.id, e.area_id::text, e.cargo, e.jefe_inmediato));
end $$;
revoke all on function public.jefe_inmediato_opciones(text) from public, anon;
grant execute on function public.jefe_inmediato_opciones(text) to authenticated;

-- Jornada: valores estándar
update public.empleados set jornada = case lower(trim(jornada))
    when 'lunes a sábado' then 'Lunes a sábado' when 'lunes a sabado' then 'Lunes a sábado'
    when 'lunes a viernes' then 'Lunes a viernes' when 'turnos' then 'Por turnos' when 'por turnos' then 'Por turnos'
    else jornada end
 where jornada is not null;

-- Jornada y horario desde el módulo de horarios (si ya tienen uno registrado)
update public.empleados e set
  jornada = coalesce(e.jornada, case when h.tipo = 'rotativo' then 'Por turnos'
                                     when h.dias_laborales like '%"S"%' then 'Lunes a sábado' else 'Lunes a viernes' end),
  horario = coalesce(e.horario, case when h.tipo = 'rotativo' then 'Asignado por el jefe'
    else nullif(concat_ws(' a ', coalesce(nullif(h.entrada, ''), (h.dias_detalle::jsonb -> 'L' ->> 'entrada')),
                                  coalesce(nullif(h.salida, ''),  (h.dias_detalle::jsonb -> 'L' ->> 'salida'))), '') end)
  from public.horarios h
 where h.emp_id = e.id and (e.jornada is null or e.horario is null);

-- ─── Nómina confidencial ─────────────────────────────────────
create table if not exists public.empleados_nomina (
  emp_id                  text primary key references public.empleados(id) on delete cascade,
  salario                 numeric,
  auxilio_transporte      numeric,
  no_salarial_mensual     numeric,    -- bono no salarial fijo mensual
  no_salarial_ocasional   numeric,    -- bono no salarial ocasional
  bono_concepto           text,       -- a qué corresponde el bono
  dotacion                boolean,
  clase_riesgo            text,
  devengo                 numeric,
  total                   numeric,
  sub_total_neto          numeric,
  sub_total_prestacional  numeric,
  cesantias               numeric,
  int_cesantias           numeric,
  prima                   numeric,
  vacaciones              numeric,
  prestaciones            numeric,
  pension_patronal        numeric,
  salud_patronal          numeric,
  caja                    numeric,
  sena                    numeric,
  icbf                    numeric,
  parafiscales            numeric,
  arl                     numeric,
  seguridad_social        numeric,
  costo_mes               numeric,
  fuente                  text default 'manual',
  updated_by              text default '',
  updated_at              timestamptz default now()
);
alter table public.empleados_nomina enable row level security;
revoke all on public.empleados_nomina from anon;
grant select, insert, update, delete on public.empleados_nomina to authenticated;
drop policy if exists en_sel on public.empleados_nomina;
drop policy if exists en_wri on public.empleados_nomina;
-- fn_lee_todo: superadmin, analista/líder RRHH, gerencia, jurídico. NO empleado ni líder de área.
create policy en_sel on public.empleados_nomina for select to authenticated using (public.fn_lee_todo());
create policy en_wri on public.empleados_nomina for all to authenticated
  using (public.fn_es_rrhh()) with check (public.fn_es_rrhh());

select public.fn_sincronizar_jefes();
select pg_notify('pgrst', 'reload schema');
