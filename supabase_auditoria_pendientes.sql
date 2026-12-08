-- ═══════════════════════════════════════════════════════════════
-- SPECIAL RRHH · PENDIENTES DE LA AUDITORÍA
--   1. Módulos que no guardaban (tablas con RLS activo y sin reglas):
--      Buzón, HSEQ (documentos, certificaciones, comités COPASST/COCOLAB),
--      capacitaciones y sus asignaciones, certificados externos y
--      retroalimentaciones.
--   2. Disciplinarios: faltaban 12 columnas que la app envía, por eso
--      ningún proceso se guardaba. Visto bueno del líder de otra área por
--      ÁREA (lo da quien lidere el área del colaborador, titular o encargado)
--      y directorio mínimo para que el líder solicite sobre otra área.
--   3. Limpieza: funciones de disparador sin ejecución directa, funciones
--      internas sin acceso anónimo, search_path fijo.
-- Requiere: supabase_lider_multiarea.sql y supabase_seguridad_rls.sql
-- Ejecutar en Supabase → SQL Editor (se puede ejecutar más de una vez).
-- ═══════════════════════════════════════════════════════════════

-- ─── Funciones de apoyo ─────────────────────────────────────
-- Gestiona HSEQ: Super Admin, RRHH (analista / líder) y el líder de HSEQ (área 14)
create or replace function public.fn_hseq_gestiona()
  returns boolean language sql stable security definer set search_path = public as
$$ select coalesce(public.fn_rol() in ('superadmin', 'analista_rrhh', 'lider_rrhh'), false)
       or coalesce(public.fn_rol() = 'lider_area' and public.fn_es_mi_area('14'), false) $$;

-- Ve el módulo HSEQ completo (gerencia y jurídica en solo lectura)
create or replace function public.fn_hseq_ve()
  returns boolean language sql stable security definer set search_path = public as
$$ select public.fn_hseq_gestiona() or coalesce(public.fn_rol() in ('gerencia', 'juridico'), false) $$;

-- ¿Es miembro activo de ese comité (copasst / cocolab)?
create or replace function public.fn_comite_hseq_miembro(p_comite text)
  returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from public.comite_miembros m
                   where m.comite = p_comite and m.emp_id = public.fn_emp() and coalesce(m.activo, true)) $$;

-- ¿Le corresponde este mensaje del buzón? (destinatario real o superadmin)
create or replace function public.fn_buzon_destinatario(p_destino text, p_area text)
  returns boolean language sql stable security definer set search_path = public as
$$ select coalesce(public.fn_rol() = 'superadmin', false)
       or (p_destino = 'rrhh'     and coalesce(public.fn_rol() in ('analista_rrhh', 'lider_rrhh'), false))
       or (p_destino = 'gerencia' and coalesce(public.fn_rol() in ('gerencia', 'juridico'), false))
       or (p_destino = 'area'     and coalesce(public.fn_rol() = 'lider_area', false) and public.fn_es_mi_area(p_area))
       or (p_destino in ('copasst', 'cocolab') and public.fn_comite_hseq_miembro(p_destino)) $$;

grant execute on function public.fn_hseq_gestiona(), public.fn_hseq_ve(), public.fn_comite_hseq_miembro(text),
  public.fn_buzon_destinatario(text, text) to authenticated;

-- ─── 1a. Buzón ──────────────────────────────────────────────
-- Cualquiera con sesión escribe (anónimo: sin emp_id). Lo ve quien lo envió
-- (si no es anónimo) y el destinatario; el destinatario lo gestiona.
drop policy if exists buzon_sel on public.buzon_mensajes;
drop policy if exists buzon_ins on public.buzon_mensajes;
drop policy if exists buzon_upd on public.buzon_mensajes;
drop policy if exists buzon_del on public.buzon_mensajes;
create policy buzon_sel on public.buzon_mensajes for select to authenticated
  using ((emp_id is not null and emp_id = public.fn_emp()) or public.fn_buzon_destinatario(destino, destino_area_id));
create policy buzon_ins on public.buzon_mensajes for insert to authenticated
  with check (emp_id is null or emp_id = public.fn_emp() or public.fn_buzon_destinatario(destino, destino_area_id));
create policy buzon_upd on public.buzon_mensajes for update to authenticated
  using (public.fn_buzon_destinatario(destino, destino_area_id))
  with check (public.fn_buzon_destinatario(destino, destino_area_id));
create policy buzon_del on public.buzon_mensajes for delete to authenticated
  using (coalesce(public.fn_rol() = 'superadmin', false));

-- ─── 1b. Capacitaciones (HSEQ y PESV) ───────────────────────
drop policy if exists cap_sel on public.capacitaciones;
drop policy if exists cap_wri on public.capacitaciones;
create policy cap_sel on public.capacitaciones for select to authenticated using (true);
create policy cap_wri on public.capacitaciones for all to authenticated
  using (public.fn_hseq_gestiona() or public.fn_pesv_puede_editar())
  with check (public.fn_hseq_gestiona() or public.fn_pesv_puede_editar());

drop policy if exists capasig_sel on public.capacitacion_asignaciones;
drop policy if exists capasig_wri on public.capacitacion_asignaciones;
create policy capasig_sel on public.capacitacion_asignaciones for select to authenticated
  using (public.fn_hseq_ve() or public.fn_pesv_puede_editar() or emp_id = public.fn_emp()
         or (public.fn_rol() = 'lider_area' and public.fn_emp_en_mi_area(emp_id)));
-- El colaborador sube el certificado de su propia capacitación
create policy capasig_wri on public.capacitacion_asignaciones for all to authenticated
  using (public.fn_hseq_gestiona() or public.fn_pesv_puede_editar() or emp_id = public.fn_emp())
  with check (public.fn_hseq_gestiona() or public.fn_pesv_puede_editar() or emp_id = public.fn_emp());

-- Al colaborador solo se le guarda el certificado; la validación es de HSEQ
create or replace function public.fn_capasig_control()
  returns trigger language plpgsql security definer set search_path = public as
$$
begin
  if auth.uid() is null or public.fn_hseq_gestiona() or public.fn_pesv_puede_editar() then return new; end if;
  if tg_op = 'INSERT' then
    if exists (select 1 from public.capacitacion_asignaciones where id = new.id) then return new; end if;
    raise exception 'Solo HSEQ o RRHH asignan capacitaciones';
  end if;
  new := jsonb_populate_record(new, to_jsonb(old) - array['certificado_url', 'certificado_nombre', 'certificado_estado',
                                                          'estado', 'fecha_completado', 'observaciones']);
  if coalesce(new.certificado_estado, '') not in ('pendiente', 'sin_cargar') then new.certificado_estado := old.certificado_estado; end if;
  if coalesce(new.estado, '') not in ('pendiente', 'en_curso', 'completada') then new.estado := old.estado; end if;
  return new;
end $$;
drop trigger if exists trg_capasig_control on public.capacitacion_asignaciones;
create trigger trg_capasig_control before insert or update on public.capacitacion_asignaciones
  for each row execute function public.fn_capasig_control();

-- ─── 1c. Certificados externos ──────────────────────────────
drop policy if exists certext_sel on public.certificados_externos;
drop policy if exists certext_wri on public.certificados_externos;
create policy certext_sel on public.certificados_externos for select to authenticated
  using (public.fn_hseq_ve() or emp_id = public.fn_emp()
         or (public.fn_rol() = 'lider_area' and public.fn_emp_en_mi_area(emp_id)));
create policy certext_wri on public.certificados_externos for all to authenticated
  using (public.fn_hseq_gestiona() or emp_id = public.fn_emp())
  with check (public.fn_hseq_gestiona() or emp_id = public.fn_emp());

-- El colaborador registra sus certificados; aprobarlos es de HSEQ
create or replace function public.fn_certext_control()
  returns trigger language plpgsql security definer set search_path = public as
$$
begin
  if auth.uid() is null or public.fn_hseq_gestiona() then return new; end if;
  if tg_op = 'INSERT' and not exists (select 1 from public.certificados_externos where id = new.id) then
    new.estado := 'pendiente'; new.validado_por := ''; new.fecha_validacion := '';
    return new;
  end if;
  if tg_op = 'UPDATE' then
    new.validado_por := old.validado_por; new.fecha_validacion := old.fecha_validacion;
    new.estado := case when new.estado = 'pendiente' then 'pendiente' else old.estado end;
  end if;
  return new;
end $$;
drop trigger if exists trg_certext_control on public.certificados_externos;
create trigger trg_certext_control before insert or update on public.certificados_externos
  for each row execute function public.fn_certext_control();

-- ─── 1d. HSEQ: comités, documentos y certificaciones ────────
drop policy if exists cmiem_sel on public.comite_miembros;
drop policy if exists cmiem_wri on public.comite_miembros;
create policy cmiem_sel on public.comite_miembros for select to authenticated using (true);   -- quién integra cada comité es público
create policy cmiem_wri on public.comite_miembros for all to authenticated
  using (public.fn_hseq_gestiona()) with check (public.fn_hseq_gestiona());

drop policy if exists cactas_sel on public.comite_actas;
drop policy if exists cactas_wri on public.comite_actas;
create policy cactas_sel on public.comite_actas for select to authenticated
  using (public.fn_hseq_ve() or public.fn_comite_hseq_miembro(comite));
create policy cactas_wri on public.comite_actas for all to authenticated
  using (public.fn_hseq_gestiona()) with check (public.fn_hseq_gestiona());

drop policy if exists hdoc_sel on public.hseq_documentos;
drop policy if exists hdoc_wri on public.hseq_documentos;
create policy hdoc_sel on public.hseq_documentos for select to authenticated
  using (public.fn_hseq_ve() or coalesce(visible_empleados, false) or public.fn_comite_hseq_miembro(ambito));
create policy hdoc_wri on public.hseq_documentos for all to authenticated
  using (public.fn_hseq_gestiona()) with check (public.fn_hseq_gestiona());

drop policy if exists hcert_sel on public.hseq_certificaciones;
drop policy if exists hcert_wri on public.hseq_certificaciones;
create policy hcert_sel on public.hseq_certificaciones for select to authenticated using (true);
create policy hcert_wri on public.hseq_certificaciones for all to authenticated
  using (public.fn_hseq_gestiona()) with check (public.fn_hseq_gestiona());

-- ─── 1e. Retroalimentaciones (memorandos, llamados, compromisos) ─
drop policy if exists retro_sel on public.retroalimentaciones;
drop policy if exists retro_wri on public.retroalimentaciones;
create policy retro_sel on public.retroalimentaciones for select to authenticated
  using (public.fn_lee_todo() or emp_id = public.fn_emp()
         or (public.fn_rol() = 'lider_area' and public.fn_emp_en_mi_area(emp_id)));
create policy retro_wri on public.retroalimentaciones for all to authenticated
  using (public.fn_es_rrhh() or (public.fn_rol() = 'lider_area' and public.fn_emp_en_mi_area(emp_id)))
  with check (public.fn_es_rrhh() or (public.fn_rol() = 'lider_area' and public.fn_emp_en_mi_area(emp_id)));

-- ─── 2. Disciplinarios ──────────────────────────────────────
alter table public.disciplinarios
  add column if not exists etapa_actual           text default 'solicitud',
  add column if not exists creado_por_rol         text default '',
  add column if not exists etapas                 jsonb default '{}'::jsonb,
  add column if not exists solicitado_por_lider   boolean default false,
  add column if not exists area_id_solicitante    text,
  add column if not exists requiere_visto_bueno   boolean default false,
  add column if not exists lider_otra_area_id     text,      -- área del colaborador (quien la lidere da el visto bueno)
  add column if not exists lider_otra_area_nombre text,
  add column if not exists visto_bueno_lider      boolean,   -- null = pendiente
  add column if not exists respuesta_lider_area   text default '',
  add column if not exists sancion_final          text,
  add column if not exists motivacion             text default '';

-- El líder que solicitó el proceso lo sigue viendo mientras esté en solicitud
drop policy if exists disc_sel_solicitante on public.disciplinarios;
create policy disc_sel_solicitante on public.disciplinarios for select to authenticated
  using (public.fn_rol() = 'lider_area' and coalesce(estado, '') = 'pendiente_apertura'
         and (public.fn_es_mi_area(area_id_solicitante)
              or creado_por = (select p.nombre from public.perfiles p where p.user_id = auth.uid())));

-- Directorio mínimo (sin datos sensibles) para solicitar un proceso sobre otra área
create or replace function public.directorio_empleados()
  returns table (id text, name text, area_id text, cargo text)
  language plpgsql stable security definer set search_path = public as
$$
begin
  if not (public.fn_lee_todo() or coalesce(public.fn_rol() = 'lider_area', false)) then
    raise exception 'Solo líderes y RRHH consultan el directorio';
  end if;
  return query select e.id::text, e.name::text, e.area_id::text, coalesce(e.cargo, '')::text
                 from public.empleados e where coalesce(e.status, 'activo') = 'activo' order by e.name;
end $$;
revoke all on function public.directorio_empleados() from public, anon;
grant execute on function public.directorio_empleados() to authenticated;

-- ─── 3. Limpieza ────────────────────────────────────────────
-- search_path fijo (aviso de seguridad de Supabase)
alter function public.fn_comites_touch() set search_path = public;
alter function public.fn_correo_corporativo_valido(text) set search_path = public;
alter function public.fn_fecha(text) set search_path = public;
alter function public.fn_hoy_co() set search_path = public;
alter function public.fn_mes_es(text) set search_path = public;

-- Funciones de disparador: no se llaman por la API
do $$ declare f text; begin
  for f in select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.prorettype = 'trigger'::regtype loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;

-- Funciones SECURITY DEFINER que no usan las reglas de acceso: sin acceso anónimo.
-- (Las que usan las reglas se dejan: solo responden sobre el propio usuario.
--  A "authenticated" no se le da nada nuevo.)
do $$
declare f record; usadas text;
begin
  select string_agg(coalesce(qual, '') || ' ' || coalesce(with_check, ''), ' ') into usadas from pg_policies;
  for f in select p.oid::regprocedure::text firma, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.prosecdef and p.prorettype <> 'trigger'::regtype loop
    if position(f.proname || '(' in usadas) = 0 then
      execute format('revoke execute on function %s from anon', f.firma);
    end if;
  end loop;
end $$;

select pg_notify('pgrst', 'reload schema');
