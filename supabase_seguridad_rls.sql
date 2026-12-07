-- ═══════════════════════════════════════════════════════════════
-- SPECIAL RRHH · SEGURIDAD: REGLAS DE ACCESO Y ARCHIVOS
--   1. Quita las reglas "allow all" que dejaban leer y modificar los
--      datos del personal sin iniciar sesión (empleados, permisos,
--      vacaciones, incapacidades, disciplinarios, candidatos, bodega).
--   2. Permisos, vacaciones e incapacidades: cada quien ve y escribe lo
--      suyo; el líder, lo de sus áreas; RRHH todo (antes cualquier
--      usuario con sesión podía leer y cambiar lo de todos).
--   3. Ficha del empleado: el empleado y el líder solo pueden cambiar
--      documentos y foto (y el líder el área física); salario, cuenta,
--      cédula, área, etc. solo RRHH.
--   4. Disciplinarios, descuentos y solicitudes: el líder solo lo de sus
--      áreas (Financiera, área 5, gestiona todos los préstamos).
--   5. solicitudes_password: protegida (solo RRHH).
--   6. Archivos (buckets documentos y bodega): dejan de ser públicos; cada
--      quien abre sus documentos, el líder los de su equipo y RRHH todos.
-- Requiere: supabase_lider_multiarea.sql (fn_es_mi_area)
-- Ejecutar en Supabase → SQL Editor (se puede ejecutar más de una vez).
-- ═══════════════════════════════════════════════════════════════

-- ─── 1. Reglas "allow all" ──────────────────────────────────
drop policy if exists "allow all" on public.bodega;
drop policy if exists allow_all_bodega on public.bodega;
drop policy if exists allow_all_candidatos on public.candidatos;
drop policy if exists allow_all_disciplinarios on public.disciplinarios;
drop policy if exists allow_all_empleados on public.empleados;
drop policy if exists allow_all_incapacidades on public.incapacidades;
drop policy if exists allow_all_permisos on public.permisos;
drop policy if exists allow_all_vacaciones on public.vacaciones;
drop policy if exists sc_cambio_wri on public.solicitudes_cambio;
drop policy if exists sc_cert_wri on public.solicitudes_certificados;

-- ─── 2. Permisos, vacaciones, incapacidades ─────────────────
drop policy if exists permisos_wri on public.permisos;
create policy permisos_wri on public.permisos for all to authenticated
  using (public.fn_es_rrhh() or emp_id = public.fn_emp()
         or (public.fn_rol() = 'lider_area' and (public.fn_emp_en_mi_area(emp_id) or public.fn_es_mi_area(area_id_solicitante))))
  with check (public.fn_es_rrhh() or emp_id = public.fn_emp()
         or (public.fn_rol() = 'lider_area' and (public.fn_emp_en_mi_area(emp_id) or public.fn_es_mi_area(area_id_solicitante))));

drop policy if exists vacaciones_wri on public.vacaciones;
create policy vacaciones_wri on public.vacaciones for all to authenticated
  using (public.fn_es_rrhh() or emp_id = public.fn_emp() or (public.fn_rol() = 'lider_area' and public.fn_emp_en_mi_area(emp_id)))
  with check (public.fn_es_rrhh() or emp_id = public.fn_emp() or (public.fn_rol() = 'lider_area' and public.fn_emp_en_mi_area(emp_id)));

drop policy if exists incapacidades_wri on public.incapacidades;
create policy incapacidades_wri on public.incapacidades for all to authenticated
  using (public.fn_es_rrhh() or emp_id = public.fn_emp() or (public.fn_rol() = 'lider_area' and public.fn_emp_en_mi_area(emp_id)))
  with check (public.fn_es_rrhh() or emp_id = public.fn_emp() or (public.fn_rol() = 'lider_area' and public.fn_emp_en_mi_area(emp_id)));

-- ─── 3. Ficha del empleado ──────────────────────────────────
-- La app guarda la ficha completa (upsert): el empleado lo hace al subir
-- documentos y el líder al cambiar datos operativos. La regla deja pasar
-- su fila y el disparador conserva todo lo que no les corresponde.
drop policy if exists emp_ins on public.empleados;
drop policy if exists emp_upd on public.empleados;
create policy emp_ins on public.empleados for insert to authenticated
  with check (public.fn_es_rrhh() or id = public.fn_emp()
              or (public.fn_rol() = 'lider_area' and public.fn_es_mi_area(area_id::text)));
create policy emp_upd on public.empleados for update to authenticated
  using (public.fn_es_rrhh() or id = public.fn_emp()
         or (public.fn_rol() = 'lider_area' and public.fn_es_mi_area(area_id::text)))
  with check (public.fn_es_rrhh() or id = public.fn_emp()
              or (public.fn_rol() = 'lider_area' and public.fn_es_mi_area(area_id::text)));

create or replace function public.fn_emp_campos_control()
  returns trigger language plpgsql security definer set search_path = public as
$$
declare permitidos text[];
begin
  -- Procesos internos (cron, funciones del sistema) y RRHH: sin restricción
  if auth.uid() is null or public.fn_es_rrhh() then return new; end if;
  if tg_op = 'INSERT' then
    if exists (select 1 from public.empleados where id = new.id) then return new; end if;   -- upsert de una ficha existente
    raise exception 'Solo RRHH puede crear empleados';
  end if;
  permitidos := case when public.fn_rol() = 'lider_area' and new.id is distinct from public.fn_emp()
                     then array['docs', 'foto_data', 'area_fisica']
                     else array['docs', 'foto_data'] end;
  -- Todo lo demás queda como estaba
  new := jsonb_populate_record(new, to_jsonb(old) - permitidos);
  return new;
end $$;
drop trigger if exists trg_emp_campos_control on public.empleados;
create trigger trg_emp_campos_control before insert or update on public.empleados
  for each row execute function public.fn_emp_campos_control();

-- ─── 4. Disciplinarios, descuentos y solicitudes ────────────
drop policy if exists disc_wri on public.disciplinarios;
drop policy if exists disc_ins_lider on public.disciplinarios;
create policy disc_wri on public.disciplinarios for all to authenticated
  using (public.fn_es_rrhh() or (public.fn_rol() = 'lider_area' and public.fn_emp_en_mi_area(emp_id)))
  with check (public.fn_es_rrhh() or (public.fn_rol() = 'lider_area' and public.fn_emp_en_mi_area(emp_id)));
-- El líder puede solicitar un proceso para un colaborador de otra área (RRHH lo abre)
create policy disc_ins_lider on public.disciplinarios for insert to authenticated
  with check (public.fn_rol() = 'lider_area' and coalesce(estado, '') = 'pendiente_apertura');
-- …y ver las solicitudes que él mismo hizo (la app guarda con upsert, que exige poder leer la fila)
drop policy if exists disc_sel_solicitante on public.disciplinarios;
create policy disc_sel_solicitante on public.disciplinarios for select to authenticated
  using (public.fn_rol() = 'lider_area' and coalesce(estado, '') = 'pendiente_apertura'
         and creado_por = (select p.nombre from public.perfiles p where p.user_id = auth.uid()));

drop policy if exists descuentos_wri on public.descuentos;
create policy descuentos_wri on public.descuentos for all to authenticated
  using (public.fn_es_rrhh() or emp_id = public.fn_emp()
         or (public.fn_rol() = 'lider_area' and (public.fn_emp_en_mi_area(emp_id) or public.fn_es_mi_area('5'))))
  with check (public.fn_es_rrhh() or emp_id = public.fn_emp()
              or (public.fn_rol() = 'lider_area' and (public.fn_emp_en_mi_area(emp_id) or public.fn_es_mi_area('5'))));

drop policy if exists solicitudes_cambio_wri on public.solicitudes_cambio;
create policy solicitudes_cambio_wri on public.solicitudes_cambio for all to authenticated
  using (public.fn_es_rrhh() or emp_id = public.fn_emp() or (public.fn_rol() = 'lider_area' and public.fn_emp_en_mi_area(emp_id)))
  with check (public.fn_es_rrhh() or emp_id = public.fn_emp() or (public.fn_rol() = 'lider_area' and public.fn_emp_en_mi_area(emp_id)));

drop policy if exists solicitudes_certificados_wri on public.solicitudes_certificados;
create policy solicitudes_certificados_wri on public.solicitudes_certificados for all to authenticated
  using (public.fn_es_rrhh() or emp_id = public.fn_emp() or (public.fn_rol() = 'lider_area' and public.fn_emp_en_mi_area(emp_id)))
  with check (public.fn_es_rrhh() or emp_id = public.fn_emp() or (public.fn_rol() = 'lider_area' and public.fn_emp_en_mi_area(emp_id)));

-- ─── 5. Solicitudes de contraseña (las crea la función password-admin) ─
alter table public.solicitudes_password enable row level security;
drop policy if exists solpass_rrhh on public.solicitudes_password;
create policy solpass_rrhh on public.solicitudes_password for all to authenticated
  using (public.fn_es_rrhh()) with check (public.fn_es_rrhh());

-- ─── 6. Archivos ────────────────────────────────────────────
-- Nombre de carpeta tal como lo arma la app (uploadToDrive → safe())
create or replace function public.fn_storage_nombre(t text)
  returns text language sql immutable set search_path = public as
$$ select left(regexp_replace(regexp_replace(regexp_replace(normalize(coalesce(t, ''), NFD), '[̀-ͯ]', '', 'g'),
                              '[^a-zA-Z0-9._-]', '_', 'g'), '_+', '_', 'g'), 120) $$;

-- ¿Puede el usuario abrir este archivo? Ruta: carpeta/NOMBRE_EMPLEADO/archivo
create or replace function public.fn_storage_puede_ver(p_bucket text, p_name text)
  returns boolean language plpgsql stable security definer set search_path = public as
$$
declare seg text := split_part(p_name, '/', 2);
begin
  if auth.uid() is null then return false; end if;
  if p_bucket = 'bodega' or public.fn_lee_todo() then return true; end if;
  if seg <> '' and exists (select 1 from public.empleados e
                            where public.fn_storage_nombre(e.name) = seg
                              and (e.id = public.fn_emp()
                                   or (public.fn_rol() = 'lider_area' and public.fn_es_mi_area(e.area_id::text)))) then
    return true;
  end if;
  -- Financiera (área 5): formatos de nómina
  if public.fn_rol() = 'lider_area' and split_part(p_name, '/', 1) = 'nomina' and public.fn_es_mi_area('5') then return true; end if;
  return false;
end $$;
revoke all on function public.fn_storage_puede_ver(text, text) from public, anon;
grant execute on function public.fn_storage_puede_ver(text, text) to authenticated;

update storage.buckets set public = false where id in ('documentos', 'bodega');

drop policy if exists docs_select on storage.objects;
drop policy if exists docs_insert on storage.objects;
drop policy if exists docs_update on storage.objects;
drop policy if exists docs_delete on storage.objects;
drop policy if exists app_read_docs on storage.objects;
drop policy if exists app_insert_docs on storage.objects;
drop policy if exists app_update_docs on storage.objects;
drop policy if exists docs_sel on storage.objects;
drop policy if exists docs_ins on storage.objects;
drop policy if exists docs_upd on storage.objects;
drop policy if exists docs_del on storage.objects;

create policy docs_sel on storage.objects for select to authenticated
  using (bucket_id in ('documentos', 'bodega')
         and (owner_id = auth.uid()::text or public.fn_storage_puede_ver(bucket_id, name)));
create policy docs_ins on storage.objects for insert to authenticated
  with check (bucket_id = 'documentos'
              or (bucket_id = 'bodega' and (public.fn_es_rrhh() or (public.fn_rol() = 'lider_area' and public.fn_es_mi_area('14')))));
create policy docs_upd on storage.objects for update to authenticated
  using (bucket_id in ('documentos', 'bodega') and (public.fn_es_rrhh() or owner_id = auth.uid()::text));
create policy docs_del on storage.objects for delete to authenticated
  using (bucket_id in ('documentos', 'bodega') and public.fn_es_rrhh());

select pg_notify('pgrst', 'reload schema');

-- ─── Verificar (debe dar 0 en todo) ─────────────────────────
-- begin; set local role anon; select count(*) from public.empleados; select count(*) from public.permisos; rollback;
