-- ═══════════════════════════════════════════════════════════════
-- SPECIAL RRHH · ACCESOS POR NIVEL · PESV POR EMPRESA · SISI-PESV
--
-- 1) Accesos del líder de un área con NIVEL por módulo:
--      pesv:editar | pesv:leer        → módulo PESV (incluye SISI-PESV)
--      bodega:editar | bodega:cargar  → bodega documental
--      hseq:leer                      → módulo HSEQ en lectura
--      sig:leer                       → Sistema de gestión documental (SIG)
--                                       y Procesos y KPI de HSEQ & SIG
--    Se aplican en tablas Y en el almacenamiento de archivos.
-- 2) PESV por empresa: cada empresa tiene su evaluación (24 pasos, plan,
--    indicadores). La evaluación existente queda en Special Car S.A.S.
-- 3) SISI-PESV: repositorio por empresa de modelos de cartas,
--    certificaciones, actas, políticas y formatos de la norma, con su paso,
--    vigencia y estado de reporte a Supertransporte (SISI).
-- ═══════════════════════════════════════════════════════════════

-- ─── 1. Accesos por nivel ────────────────────────────────────
update public.areas set accesos = array(
  select distinct case x when 'pesv' then 'pesv:editar' when 'bodega' then 'bodega:cargar'
                         when 'hseq_lectura' then 'hseq:leer' when 'sig_lectura' then 'sig:leer' else x end
    from unnest(accesos) x)
 where accesos && array['pesv', 'bodega', 'hseq_lectura', 'sig_lectura'];
-- Líder PESV: PESV editar, SIG leer, bodega cargar y editar, HSEQ leer
update public.areas set accesos = '{pesv:editar,bodega:editar,sig:leer,hseq:leer}'
 where lower(trim(name)) = 'pesv';

-- ¿Tiene el líder conectado el acceso k (nivel exacto) por alguna de sus áreas?
create or replace function public.fn_tiene_acceso(k text) returns boolean
language sql stable security definer set search_path = public as
$$ select coalesce(public.fn_rol() = 'lider_area' and k = any(public.fn_mis_accesos()), false) $$;
revoke all on function public.fn_tiene_acceso(text) from public, anon;
grant execute on function public.fn_tiene_acceso(text) to authenticated;

create or replace function public.fn_mis_areas_lectura() returns text[]
language sql stable security definer set search_path = public as
$$
  select coalesce(array_agg(distinct x), '{}') from (
    select unnest(a.areas_lectura) x from areas a
     where public.fn_rol() = 'lider_area' and a.id::text in (select * from public.fn_mis_areas())
    union all
    select '14' where public.fn_tiene_acceso('sig:leer')
  ) z
$$;
create or replace function public.fn_pesv_puede_editar() returns boolean
language sql stable security definer set search_path = public as
$$
  select coalesce(public.fn_sig_rol() in ('superadmin', 'analista_rrhh', 'lider_rrhh'), false)
      or coalesce(public.fn_sig_rol() = 'lider_area' and public.fn_es_mi_area('14'), false)
      or public.fn_tiene_acceso('pesv:editar')
$$;
create or replace function public.fn_pesv_puede_ver() returns boolean
language sql stable security definer set search_path = public as
$$
  select public.fn_pesv_puede_editar()
      or coalesce(public.fn_sig_rol() in ('gerencia', 'juridico'), false)
      or public.fn_tiene_acceso('pesv:leer')
$$;
create or replace function public.fn_hseq_ve() returns boolean
language sql stable security definer set search_path = public as
$$
  select public.fn_hseq_gestiona()
      or coalesce(public.fn_rol() in ('gerencia', 'juridico'), false)
      or public.fn_tiene_acceso('hseq:leer')
$$;
-- SIG documental: lectura completa (no solo lo publicado para su perfil)
create or replace function public.fn_gd_lee_todo() returns boolean
language sql stable security definer set search_path = public as
$$
  select public.fn_gd_gestiona()
      or coalesce(public.fn_rol() in ('gerencia', 'analista_rrhh', 'lider_rrhh'), false)
      or public.fn_tiene_acceso('sig:leer')
$$;

-- Bodega documental: cargar (crear) y editar/eliminar por separado
create or replace function public.fn_bodega_carga() returns boolean
language sql stable security definer set search_path = public as
$$
  select public.fn_es_rrhh()
      or coalesce(public.fn_rol() = 'lider_area' and public.fn_es_mi_area('14'), false)
      or public.fn_tiene_acceso('bodega:cargar') or public.fn_tiene_acceso('bodega:editar')
$$;
create or replace function public.fn_bodega_edita() returns boolean
language sql stable security definer set search_path = public as
$$ select public.fn_es_rrhh() or public.fn_tiene_acceso('bodega:editar') $$;
revoke all on function public.fn_bodega_carga() from public, anon;
revoke all on function public.fn_bodega_edita() from public, anon;
grant execute on function public.fn_bodega_carga() to authenticated;
grant execute on function public.fn_bodega_edita() to authenticated;

drop policy if exists bodega_wri on public.bodega;
drop policy if exists bodega_ins on public.bodega;
drop policy if exists bodega_upd on public.bodega;
drop policy if exists bodega_del on public.bodega;
create policy bodega_ins on public.bodega for insert to authenticated with check (public.fn_bodega_carga());
create policy bodega_upd on public.bodega for update to authenticated using (public.fn_bodega_edita()) with check (public.fn_bodega_edita());
create policy bodega_del on public.bodega for delete to authenticated using (public.fn_bodega_edita());

-- Archivos de la bodega (bucket 'bodega') con las mismas reglas
drop policy if exists docs_ins on storage.objects;
drop policy if exists docs_upd on storage.objects;
drop policy if exists docs_del on storage.objects;
create policy docs_ins on storage.objects for insert to authenticated with check (
  bucket_id = 'documentos' or (bucket_id = 'bodega' and public.fn_bodega_carga()));
create policy docs_upd on storage.objects for update to authenticated using (
  (bucket_id = 'documentos' and (public.fn_es_rrhh() or owner_id = auth.uid()::text))
  or (bucket_id = 'bodega' and (public.fn_bodega_edita() or owner_id = auth.uid()::text)));
create policy docs_del on storage.objects for delete to authenticated using (
  (bucket_id = 'documentos' and public.fn_es_rrhh())
  or (bucket_id = 'bodega' and public.fn_bodega_edita()));

-- Guardar área: valida los accesos por nivel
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
  v_acc := array(select distinct x from unnest(coalesce(p_accesos, '{}')) x
                  where x in ('pesv:editar', 'pesv:leer', 'bodega:editar', 'bodega:cargar', 'hseq:leer', 'sig:leer'));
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

-- ─── 2. PESV por empresa ─────────────────────────────────────
alter table public.pesv_evaluaciones add column if not exists empresa_id text;
update public.pesv_evaluaciones set empresa_id = 'emp1' where empresa_id is null;
alter table public.pesv_evaluaciones alter column empresa_id set default 'emp1';
create index if not exists pesv_eval_empresa_idx on public.pesv_evaluaciones (empresa_id, anio);

-- Autoevaluación mensual: una foto por empresa (su evaluación más reciente).
-- Desde la app se puede pedir la de una evaluación puntual (p_eval).
drop function if exists public.pesv_autoevaluacion_mensual(text, boolean);
create or replace function public.pesv_autoevaluacion_mensual(p_origen text default 'automatica', p_forzar boolean default false, p_eval text default null)
returns jsonb language plpgsql security definer set search_path = public as
$$
declare
  ev  record;
  per text := to_char(now() at time zone 'America/Bogota', 'YYYY-MM');
  pct numeric; n int; total int := 0; ultimo numeric; nombre text;
begin
  if auth.uid() is not null and not public.fn_pesv_puede_editar() then
    raise exception 'Sin permiso para registrar la autoevaluación del PESV';
  end if;
  for ev in
    select distinct on (coalesce(e.empresa_id, 'emp1')) e.*
      from public.pesv_evaluaciones e
     where p_eval is null or e.id = p_eval
     order by coalesce(e.empresa_id, 'emp1'), e.anio desc, e.updated_at desc
  loop
    continue when coalesce(ev.resumen ->> 'pct', '') = '';
    pct := round((ev.resumen ->> 'pct')::numeric, 1); ultimo := pct; n := 0;
    nombre := coalesce((select c.datos ->> 'name' from public.empresas_config c where c.id = ev.empresa_id), ev.empresa_id, '');
    if p_forzar then
      insert into public.pesv_autoevaluaciones (id, eval_id, anio, periodo, pct, avance, resumen, origen, creada_por)
      values (ev.id || '-' || per, ev.id, ev.anio, per, pct, (ev.resumen ->> 'avance')::numeric, ev.resumen, p_origen, coalesce(ev.actualizado_por, ''))
      on conflict (eval_id, periodo) do update
        set pct = excluded.pct, avance = excluded.avance, resumen = excluded.resumen, origen = excluded.origen, created_at = now();
      n := 1;
    else
      insert into public.pesv_autoevaluaciones (id, eval_id, anio, periodo, pct, avance, resumen, origen, creada_por)
      values (ev.id || '-' || per, ev.id, ev.anio, per, pct, (ev.resumen ->> 'avance')::numeric, ev.resumen, p_origen, 'Sistema')
      on conflict (eval_id, periodo) do nothing;
      get diagnostics n = row_count;
    end if;
    if n > 0 then
      total := total + 1;
      insert into public.notificaciones (id, para_rol, titulo, mensaje, tipo, ref_tabla, ref_id, vista, creada_por)
      select 'pesv-auto-' || per || '-' || coalesce(ev.empresa_id, 'emp1') || '-' || r || case when p_forzar then '-' || extract(epoch from now())::bigint else '' end, r,
             '📊 Autoevaluación PESV ' || nombre || ' · ' || public.fn_mes_es(per) || ': ' || pct || '%',
             coalesce(ev.resumen ->> 'pasosCumplen', '0') || ' de ' || coalesce(ev.resumen ->> 'pasosAplican', '24') || ' pasos cumplen · '
               || coalesce(ev.resumen ->> 'noCumple', '0') || ' criterios en "no cumple" · '
               || coalesce(ev.resumen ->> 'accVencidas', '0') || ' acciones vencidas',
             'pesv', 'pesv', ev.id, 'pesv', 'Sistema'
      from unnest(array['rrhh', 'hseq', 'gerencia', 'superadmin']) r
      on conflict (id) do nothing;
    end if;
  end loop;
  if ultimo is null then return jsonb_build_object('ok', false, 'motivo', 'sin_resumen'); end if;
  return jsonb_build_object('ok', true, 'periodo', per, 'pct', ultimo, 'nueva', total > 0, 'empresas', total);
end $$;
revoke all on function public.pesv_autoevaluacion_mensual(text, boolean, text) from public, anon;
grant execute on function public.pesv_autoevaluacion_mensual(text, boolean, text) to authenticated;

-- ─── 3. SISI-PESV ────────────────────────────────────────────
create table if not exists public.pesv_sisi (
  id              text primary key,
  empresa_id      text not null,
  categoria       text not null default 'otro',  -- carta, certificacion, acta, politica, designacion, formato, procedimiento, informe, otro
  tipo            text not null default 'documento',  -- 'modelo' (plantilla) | 'documento' (firmado / vigente)
  titulo          text not null,
  descripcion     text default '',
  paso            integer,                      -- paso de la Res. 40595 de 2022 (1 a 24)
  archivo_ruta    text,                         -- storage: sig/pesv/sisi/<empresa>/<id>/<archivo>
  archivo_nombre  text,
  version         text default '1',
  vigencia_hasta  date,
  estado          text not null default 'vigente',  -- borrador | vigente | reportado | vencido
  reportado_sisi  date,                         -- fecha en que se reportó en SISI (Supertransporte)
  creado_por      text default '',
  updated_by      text default '',
  created_at      timestamptz default now(),
  updated_at      timestamptz default now(),
  constraint pesv_sisi_paso_ck check (paso is null or paso between 1 and 24),
  constraint pesv_sisi_estado_ck check (estado in ('borrador', 'vigente', 'reportado', 'vencido')),
  constraint pesv_sisi_tipo_ck check (tipo in ('modelo', 'documento'))
);
create index if not exists pesv_sisi_empresa_idx on public.pesv_sisi (empresa_id, categoria);
alter table public.pesv_sisi enable row level security;
revoke all on public.pesv_sisi from anon;
grant select, insert, update, delete on public.pesv_sisi to authenticated;
drop policy if exists sisi_sel on public.pesv_sisi;
drop policy if exists sisi_wri on public.pesv_sisi;
create policy sisi_sel on public.pesv_sisi for select to authenticated using (public.fn_pesv_puede_ver());
create policy sisi_wri on public.pesv_sisi for all to authenticated
  using (public.fn_pesv_puede_editar()) with check (public.fn_pesv_puede_editar());
-- Los archivos van en el bucket 'sig' bajo 'pesv/…': ya los protege sig_storage_* con fn_pesv_puede_*

select pg_notify('pgrst', 'reload schema');
