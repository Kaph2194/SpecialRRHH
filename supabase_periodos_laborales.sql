-- ═══════════════════════════════════════════════════════════════
-- SPECIAL RRHH · PERIODOS LABORALES (REINGRESOS)
-- Un colaborador es una sola ficha (una cédula). El periodo actual
-- vive en `empleados` (fecha_ingreso, fecha_retiro, status, empresa,
-- cargo, área). Los periodos anteriores quedan en `empleados_periodos`.
--   · RRHH ve y edita los periodos; Gerencia y Jurídica los consultan;
--     el colaborador ve los suyos.
--   · empleado_reingreso(): pasa el periodo actual de un retirado al
--     historial y abre el nuevo periodo en la misma ficha.
-- ═══════════════════════════════════════════════════════════════

alter table public.empleados add column if not exists motivo_retiro text;

create table if not exists public.empleados_periodos (
  id            text primary key default ('pl' || replace(gen_random_uuid()::text, '-', '')),
  emp_id        text not null references public.empleados(id) on delete cascade,
  empresa_id    text,
  cargo         text default '',
  area_id       integer,
  fecha_ingreso date not null,
  fecha_retiro  date,
  motivo_retiro text default '',
  notas         text default '',
  fuente        text default 'manual',     -- manual | reingreso | base_maestra
  creado_por    text default '',
  created_at    timestamptz default now(),
  constraint empleados_periodos_fechas check (fecha_retiro is null or fecha_retiro >= fecha_ingreso)
);
create index if not exists empleados_periodos_emp_idx on public.empleados_periodos (emp_id, fecha_ingreso desc);

alter table public.empleados_periodos enable row level security;
drop policy if exists per_sel on public.empleados_periodos;
drop policy if exists per_ins on public.empleados_periodos;
drop policy if exists per_upd on public.empleados_periodos;
drop policy if exists per_del on public.empleados_periodos;
create policy per_sel on public.empleados_periodos for select to authenticated
  using (public.fn_lee_todo() or emp_id = public.fn_emp());
create policy per_ins on public.empleados_periodos for insert to authenticated with check (public.fn_es_rrhh());
create policy per_upd on public.empleados_periodos for update to authenticated
  using (public.fn_es_rrhh()) with check (public.fn_es_rrhh());
create policy per_del on public.empleados_periodos for delete to authenticated using (public.fn_es_rrhh());

-- Fecha de texto de empleados → date (tolera datos viejos mal escritos)
create or replace function public.fn_fecha_txt(t text) returns date
  language plpgsql immutable set search_path = public as
$$
begin
  if coalesce(t, '') ~ '^\d{4}-\d{2}-\d{2}$' then return t::date; end if;
  if coalesce(t, '') ~ '^\d{1,2}/\d{1,2}/\d{4}$' then return to_date(t, 'DD/MM/YYYY'); end if;
  return null;
exception when others then return null;
end $$;

-- Reingreso: el periodo actual (ya retirado) pasa al historial y la ficha
-- queda activa con el nuevo periodo.
create or replace function public.empleado_reingreso(p_emp text, p_fecha_ingreso date, p_empresa text default null,
                                                    p_cargo text default null, p_area integer default null,
                                                    p_motivo_anterior text default null)
  returns jsonb language plpgsql security definer set search_path = public as
$$
declare e public.empleados; fi date; fr date; yo text;
begin
  if not public.fn_es_rrhh() then raise exception 'Solo Recursos Humanos registra reingresos' using errcode = 'P0001'; end if;
  select * into e from public.empleados where id = p_emp for update;
  if not found then raise exception 'No se encontró la ficha del colaborador' using errcode = 'P0001'; end if;
  if coalesce(e.status, 'activo') <> 'retirado' then
    raise exception 'Para registrar un reingreso, el colaborador debe estar retirado' using errcode = 'P0001'; end if;
  if p_fecha_ingreso is null then raise exception 'Indica la fecha del nuevo ingreso' using errcode = 'P0001'; end if;
  fi := public.fn_fecha_txt(e.fecha_ingreso);
  fr := public.fn_fecha_txt(e.fecha_retiro);
  if fr is not null and p_fecha_ingreso <= fr then
    raise exception 'El nuevo ingreso debe ser posterior al retiro anterior (%)', to_char(fr, 'DD/MM/YYYY') using errcode = 'P0001'; end if;
  if fi is not null and p_fecha_ingreso <= fi then
    raise exception 'El nuevo ingreso debe ser posterior al ingreso anterior (%)', to_char(fi, 'DD/MM/YYYY') using errcode = 'P0001'; end if;
  yo := coalesce((select nombre from public.perfiles where user_id = auth.uid()), '');

  if fi is not null then
    insert into public.empleados_periodos (emp_id, empresa_id, cargo, area_id, fecha_ingreso, fecha_retiro, motivo_retiro, fuente, creado_por, notas)
    values (e.id, e.empresa_id, e.cargo, e.area_id, fi, coalesce(fr, p_fecha_ingreso - 1),
            coalesce(nullif(trim(p_motivo_anterior), ''), e.motivo_retiro, ''), 'reingreso', yo,
            case when fr is null then 'Sin fecha de retiro registrada: se tomó el día anterior al reingreso' else '' end);
  end if;

  -- Nuevo periodo: las vacaciones arrancan desde cero (se liquidaron al retiro)
  update public.empleados
     set status = 'activo', fecha_ingreso = to_char(p_fecha_ingreso, 'YYYY-MM-DD'), fecha_retiro = null, motivo_retiro = null,
         empresa_id = coalesce(nullif(p_empresa, ''), empresa_id), cargo = coalesce(nullif(p_cargo, ''), cargo),
         area_id = coalesce(p_area, area_id), vac_pendientes_importados = null, vac_fecha_limite = null
   where id = e.id;

  begin   -- rastro (si la tabla de auditoría no existe, no interrumpe)
    insert into public.auditoria (id, fecha, usuario, accion, entidad, entidad_id, detalle)
    values ('au' || replace(gen_random_uuid()::text, '-', ''), now(), yo, 'reingreso', 'empleados', e.id,
            e.name || ' reingresa el ' || to_char(p_fecha_ingreso, 'DD/MM/YYYY'));
  exception when others then null;
  end;
  return jsonb_build_object('ok', true, 'emp_id', e.id);
end $$;
revoke all on function public.empleado_reingreso(text, date, text, text, integer, text) from public, anon;
grant execute on function public.empleado_reingreso(text, date, text, text, integer, text) to authenticated;
revoke all on function public.fn_fecha_txt(text) from public, anon;

select pg_notify('pgrst', 'reload schema');
