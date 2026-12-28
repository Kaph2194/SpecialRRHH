-- ═══════════════════════════════════════════════════════════════
-- SPECIAL RRHH — HSEQ · Estándares mínimos del SG-SST
-- Resolución 0312 de 2019 (Ministerio del Trabajo), artículo 27:
-- 60 ítems, 7 estándares, ciclo PHVA, 100 puntos.
--
-- Una autoevaluación por empresa y año, con la calificación de cada
-- ítem (cumple / no cumple / no aplica), evidencias en el almacén
-- privado 'sig' (ruta sst/…) y el plan de mejoramiento (artículo 28).
-- HSEQ y RRHH editan; Gerencia y Jurídica consultan.
-- ═══════════════════════════════════════════════════════════════

create table if not exists public.sst_evaluaciones (
  id             text primary key,
  empresa_id     text not null default 'emp1',
  anio           integer not null,
  fecha          date,
  responsable    text,
  trabajadores   integer,
  clase_riesgo   text,
  estado         text not null default 'en_curso' check (estado in ('en_curso', 'cerrada')),
  respuestas     jsonb not null default '{}'::jsonb,
  acciones       jsonb not null default '[]'::jsonb,
  resumen        jsonb not null default '{}'::jsonb,
  actualizado_por text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (empresa_id, anio)
);

alter table public.sst_evaluaciones enable row level security;
drop policy if exists sst_sel on public.sst_evaluaciones;
drop policy if exists sst_ins on public.sst_evaluaciones;
drop policy if exists sst_upd on public.sst_evaluaciones;
drop policy if exists sst_del on public.sst_evaluaciones;
create policy sst_sel on public.sst_evaluaciones for select to authenticated using (public.fn_hseq_ve());
create policy sst_ins on public.sst_evaluaciones for insert to authenticated with check (public.fn_hseq_gestiona());
create policy sst_upd on public.sst_evaluaciones for update to authenticated using (public.fn_hseq_gestiona()) with check (public.fn_hseq_gestiona());
create policy sst_del on public.sst_evaluaciones for delete to authenticated using (public.fn_hseq_gestiona());
grant select, insert, update, delete on public.sst_evaluaciones to authenticated;

create or replace function public.fn_sst_tocar() returns trigger language plpgsql as
$$ begin new.updated_at := now(); return new; end $$;
drop trigger if exists trg_sst_tocar on public.sst_evaluaciones;
create trigger trg_sst_tocar before update on public.sst_evaluaciones
  for each row execute function public.fn_sst_tocar();

-- Evidencias: almacén 'sig', carpeta sst/ (HSEQ carga; quien ve HSEQ consulta)
drop policy if exists sig_storage_sel on storage.objects;
drop policy if exists sig_storage_ins on storage.objects;
drop policy if exists sig_storage_del on storage.objects;
create policy sig_storage_sel on storage.objects for select to authenticated using (
  bucket_id = 'sig' and (
       (split_part(name, '/', 1) = 'pesv' and public.fn_pesv_puede_ver())
    or (split_part(name, '/', 1) = 'sst'  and public.fn_hseq_ve())
    or (split_part(name, '/', 1) not in ('pesv', 'sst') and public.fn_sig_puede_ver(split_part(name, '/', 1)))));
create policy sig_storage_ins on storage.objects for insert to authenticated with check (
  bucket_id = 'sig' and (
       (split_part(name, '/', 1) = 'pesv' and public.fn_pesv_puede_editar())
    or (split_part(name, '/', 1) = 'sst'  and public.fn_hseq_gestiona())
    or (split_part(name, '/', 1) not in ('pesv', 'sst') and public.fn_sig_puede_gestionar(split_part(name, '/', 1)))));
create policy sig_storage_del on storage.objects for delete to authenticated using (
  bucket_id = 'sig' and (
       (split_part(name, '/', 1) = 'pesv' and public.fn_pesv_puede_editar())
    or (split_part(name, '/', 1) = 'sst'  and public.fn_hseq_gestiona())
    or (split_part(name, '/', 1) not in ('pesv', 'sst') and public.fn_sig_puede_gestionar(split_part(name, '/', 1)))));

-- Aviso a Gerencia y al CEO cuando se cargan evidencias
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
  elsif tg_table_name = 'sst_evaluaciones' then
    det := 'Estándares mínimos SG-SST ' || coalesce(r ->> 'anio', '');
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

drop trigger if exists trg_aviso_carga_gerencia on public.sst_evaluaciones;
create trigger trg_aviso_carga_gerencia after insert or update on public.sst_evaluaciones
  for each row execute function public.fn_aviso_carga_gerencia('HSEQ', 'Estándares mínimos SG-SST (Res. 0312)');
