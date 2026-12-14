-- ═══════════════════════════════════════════════════════════════
-- SPECIAL RRHH · ACCESOS POR ÁREA + DATOS QUE SOLO VIVÍAN EN EL NAVEGADOR
--
-- 1) Accesos por área: además de su propia área, el líder de un área puede
--    recibir permisos extra configurables desde «Áreas»:
--      pesv          → gestiona el módulo PESV
--      bodega        → carga documentos a la bodega documental
--      hseq_lectura  → ve el módulo HSEQ (solo lectura)
--      sig_lectura   → lee Procesos y KPI del área HSEQ & SIG
--    y lectura de Procesos y KPI de otras áreas (areas_lectura).
--    Se crea el área PESV con: PESV, bodega, HSEQ y SIG en lectura,
--    y lectura de Operaciones (12) y Logística & Transporte (3).
--
-- 2) Persistencia de datos que se perdían al recargar o solo existían en
--    un navegador: mallas de turnos, novedades de nómina (Siigo),
--    checklists de evaluación por cargo, datos de empresas, evaluación de
--    candidatos (ya tenía columnas) y datos de contacto del colaborador.
-- ═══════════════════════════════════════════════════════════════

-- ─── 1. Accesos por área ─────────────────────────────────────
alter table public.areas
  add column if not exists accesos       text[] not null default '{}',
  add column if not exists areas_lectura text[] not null default '{}';

create or replace function public.fn_mis_accesos() returns text[]
language sql stable security definer set search_path = public as
$$
  select coalesce(array_agg(distinct x), '{}')
    from areas a cross join lateral unnest(a.accesos) x
   where public.fn_rol() = 'lider_area' and a.id::text in (select * from public.fn_mis_areas())
$$;
create or replace function public.fn_mis_areas_lectura() returns text[]
language sql stable security definer set search_path = public as
$$
  select coalesce(array_agg(distinct x), '{}') from (
    select unnest(a.areas_lectura) x from areas a
     where public.fn_rol() = 'lider_area' and a.id::text in (select * from public.fn_mis_areas())
    union all
    select '14' where 'sig_lectura' = any(public.fn_mis_accesos())
  ) z
$$;
revoke all on function public.fn_mis_accesos() from public, anon;
revoke all on function public.fn_mis_areas_lectura() from public, anon;
grant execute on function public.fn_mis_accesos() to authenticated;
grant execute on function public.fn_mis_areas_lectura() to authenticated;

-- PESV: además de RRHH y el líder HSEQ, el líder de un área con acceso "pesv"
create or replace function public.fn_pesv_puede_editar() returns boolean
language sql stable security definer set search_path = public as
$$
  select coalesce(public.fn_sig_rol() in ('superadmin', 'analista_rrhh', 'lider_rrhh'), false)
      or coalesce(public.fn_sig_rol() = 'lider_area' and public.fn_es_mi_area('14'), false)
      or coalesce(public.fn_sig_rol() = 'lider_area' and 'pesv' = any(public.fn_mis_accesos()), false)
$$;
-- HSEQ en lectura
create or replace function public.fn_hseq_ve() returns boolean
language sql stable security definer set search_path = public as
$$
  select public.fn_hseq_gestiona()
      or coalesce(public.fn_rol() in ('gerencia', 'juridico'), false)
      or coalesce(public.fn_rol() = 'lider_area' and 'hseq_lectura' = any(public.fn_mis_accesos()), false)
$$;
-- Procesos y KPI: lectura de otras áreas configuradas
create or replace function public.fn_sig_puede_ver(k text) returns boolean
language sql stable security definer set search_path = public as
$$
  select coalesce(public.fn_sig_rol() in ('superadmin','gerencia','juridico','analista_rrhh','lider_rrhh'), false)
      or public.fn_sig_puede_gestionar(k)
      or coalesce(public.fn_sig_rol() = 'lider_area' and k like 'area-%' and substr(k, 6) = any(public.fn_mis_areas_lectura()), false)
$$;
-- Bodega documental: carga RRHH, el líder HSEQ y el líder de un área con acceso "bodega"
drop policy if exists bodega_wri on public.bodega;
create policy bodega_wri on public.bodega for all to authenticated
  using (public.fn_es_rrhh() or (public.fn_rol() = 'lider_area' and (public.fn_es_mi_area('14') or 'bodega' = any(public.fn_mis_accesos()))))
  with check (public.fn_es_rrhh() or (public.fn_rol() = 'lider_area' and (public.fn_es_mi_area('14') or 'bodega' = any(public.fn_mis_accesos()))));

-- Guardar área: ahora también accesos y áreas de lectura
drop function if exists public.areas_guardar(integer, text, text, text, jsonb);
create or replace function public.areas_guardar(p_id integer, p_name text, p_icon text, p_desc text, p_positions jsonb,
                                                p_accesos text[] default null, p_areas_lectura text[] default null)
returns public.areas language plpgsql security definer set search_path = public as
$$
declare v public.areas; v_nombre text := trim(coalesce(p_name, ''));
        v_pos jsonb; v_acc text[]; v_lec text[];
        v_quien text := coalesce((select nombre from perfiles where user_id = auth.uid()), '');
begin
  if not public.fn_es_rrhh() then raise exception 'Solo Recursos Humanos puede crear o editar áreas'; end if;
  if v_nombre = '' then raise exception 'El área necesita un nombre'; end if;
  if exists (select 1 from areas where lower(name) = lower(v_nombre) and id is distinct from p_id) then
    raise exception 'Ya existe un área llamada %', v_nombre;
  end if;
  select coalesce(jsonb_agg(c order by o), '[]'::jsonb) into v_pos from (
    select distinct on (lower(trim(x))) trim(x) c, min(ord) over (partition by lower(trim(x))) o
      from jsonb_array_elements_text(coalesce(p_positions, '[]'::jsonb)) with ordinality t(x, ord)
     where trim(x) <> '') z;
  -- Solo accesos conocidos y áreas que existen
  v_acc := array(select distinct x from unnest(coalesce(p_accesos, '{}')) x where x in ('pesv', 'bodega', 'hseq_lectura', 'sig_lectura'));
  v_lec := array(select distinct x from unnest(coalesce(p_areas_lectura, '{}')) x where x in (select id::text from areas) and x is distinct from p_id::text);
  if p_id is null then
    insert into areas(id, name, icon, descripcion, positions, accesos, areas_lectura, updated_by)
    values ((select coalesce(max(id), 0) + 1 from areas), v_nombre, coalesce(nullif(p_icon, ''), '🏢'), coalesce(p_desc, ''), v_pos,
            v_acc, v_lec, v_quien)
    returning * into v;
  else
    update areas set name = v_nombre, icon = coalesce(nullif(p_icon, ''), icon), descripcion = coalesce(p_desc, ''),
           positions = v_pos,
           accesos = case when p_accesos is null then accesos else v_acc end,
           areas_lectura = case when p_areas_lectura is null then areas_lectura else v_lec end,
           updated_at = now(), updated_by = v_quien
     where id = p_id returning * into v;
    if v.id is null then raise exception 'No se encontró el área %', p_id; end if;
  end if;
  return v;
end $$;
revoke all on function public.areas_guardar(integer, text, text, text, jsonb, text[], text[]) from public, anon;
grant execute on function public.areas_guardar(integer, text, text, text, jsonb, text[], text[]) to authenticated;

-- Área PESV (se había creado solo en el navegador y se perdió)
insert into public.areas (id, name, icon, descripcion, positions, accesos, areas_lectura, updated_by)
select (select coalesce(max(id), 0) + 1 from public.areas), 'PESV', '🚦', 'Plan Estratégico de Seguridad Vial',
       '["Líder PESV"]'::jsonb, '{pesv,bodega,hseq_lectura,sig_lectura}', '{3,12}', 'Configuración inicial'
 where not exists (select 1 from public.areas where lower(trim(name)) = 'pesv');
update public.areas set accesos = '{pesv,bodega,hseq_lectura,sig_lectura}', areas_lectura = '{3,12}'
 where lower(trim(name)) = 'pesv' and accesos = '{}';

-- ─── 2. Persistencia ─────────────────────────────────────────
-- Mallas de turnos por colaborador y período (antes: memoria del navegador)
create table if not exists public.mallas_turnos (
  emp_id      text not null references public.empleados(id) on delete cascade,
  periodo     text not null,                 -- 'YYYY-MM'
  malla       jsonb not null default '{}'::jsonb,
  updated_by  text default '',
  updated_at  timestamptz default now(),
  primary key (emp_id, periodo)
);
alter table public.mallas_turnos enable row level security;
grant select, insert, update, delete on public.mallas_turnos to authenticated;
drop policy if exists mt_sel on public.mallas_turnos;
drop policy if exists mt_wri on public.mallas_turnos;
create policy mt_sel on public.mallas_turnos for select to authenticated
  using (public.fn_lee_todo() or emp_id = public.fn_emp() or (public.fn_rol() = 'lider_area' and public.fn_emp_en_mi_area(emp_id)));
create policy mt_wri on public.mallas_turnos for all to authenticated
  using (public.fn_es_rrhh() or (public.fn_rol() = 'lider_area' and public.fn_emp_en_mi_area(emp_id)))
  with check (public.fn_es_rrhh() or (public.fn_rol() = 'lider_area' and public.fn_emp_en_mi_area(emp_id)));

-- Novedades de nómina para Siigo (antes: solo el navegador de quien las registró)
create table if not exists public.novedades_nomina (
  id              text primary key,
  emp_id          text references public.empleados(id) on delete cascade,
  empresa_id      text,
  tipo            text,
  periodo         text,
  cantidad        numeric,
  valor           numeric,
  descripcion     text default '',
  estado          text default 'pendiente',
  fecha_creacion  text,
  siigo_id        text,
  creado_por      text default '',
  created_at      timestamptz default now()
);
alter table public.novedades_nomina enable row level security;
grant select, insert, update, delete on public.novedades_nomina to authenticated;
drop policy if exists nn_sel on public.novedades_nomina;
drop policy if exists nn_wri on public.novedades_nomina;
create policy nn_sel on public.novedades_nomina for select to authenticated using (public.fn_lee_todo());
create policy nn_wri on public.novedades_nomina for all to authenticated using (public.fn_es_rrhh()) with check (public.fn_es_rrhh());

-- Checklist de evaluación de candidatos por cargo (antes: memoria)
create table if not exists public.checklists_cargo (
  cargo       text primary key,
  datos       jsonb not null default '{}'::jsonb,
  updated_by  text default '',
  updated_at  timestamptz default now()
);
alter table public.checklists_cargo enable row level security;
grant select, insert, update, delete on public.checklists_cargo to authenticated;
drop policy if exists cc_sel on public.checklists_cargo;
drop policy if exists cc_wri on public.checklists_cargo;
create policy cc_sel on public.checklists_cargo for select to authenticated using (coalesce(public.fn_rol(), 'empleado') <> 'empleado');
create policy cc_wri on public.checklists_cargo for all to authenticated using (public.fn_es_rrhh()) with check (public.fn_es_rrhh());

-- Datos editables de las empresas (representante legal, dirección…) (antes: un navegador)
create table if not exists public.empresas_config (
  id          text primary key,              -- emp1 … emp8 o una empresa nueva
  datos       jsonb not null default '{}'::jsonb,
  updated_by  text default '',
  updated_at  timestamptz default now()
);
alter table public.empresas_config enable row level security;
grant select, insert, update, delete on public.empresas_config to authenticated;
drop policy if exists ec_sel on public.empresas_config;
drop policy if exists ec_wri on public.empresas_config;
create policy ec_sel on public.empresas_config for select to authenticated using (true);
create policy ec_wri on public.empresas_config for all to authenticated using (public.fn_es_rrhh()) with check (public.fn_es_rrhh());

-- El colaborador puede actualizar SUS datos de contacto («Editar mi perfil»)
create or replace function public.fn_emp_campos_control() returns trigger
language plpgsql security definer set search_path = public as
$$
declare permitidos text[];
begin
  if auth.uid() is null or public.fn_es_rrhh() then return new; end if;
  if tg_op = 'INSERT' then
    if exists (select 1 from public.empleados where id = new.id) then return new; end if;
    raise exception 'Solo RRHH puede crear empleados';
  end if;
  permitidos := case
    when new.id = public.fn_emp() then array['docs', 'foto_data', 'email', 'phone', 'dir']
    when public.fn_rol() = 'lider_area' then array['docs', 'foto_data', 'area_fisica']
    else array['docs', 'foto_data'] end;
  new := jsonb_populate_record(new, to_jsonb(old) - permitidos);
  return new;
end $$;

select pg_notify('pgrst', 'reload schema');
