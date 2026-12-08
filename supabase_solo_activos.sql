-- ═══════════════════════════════════════════════════════════════
-- SPECIAL RRHH · SOLICITUDES SOLO PARA COLABORADORES ACTIVOS
--   Ningún registro NUEVO de permisos, vacaciones, incapacidades,
--   disciplinarios, préstamos/descuentos, solicitudes de cambio de datos,
--   novedades, retroalimentaciones, capacitaciones, certificados externos,
--   pruebas PESV ni miembros de comités para un colaborador retirado o
--   inactivo. Lo que ya existe se puede seguir gestionando (aprobar,
--   cerrar, archivar). Los certificados laborales NO se restringen: los
--   retirados los solicitan desde su portal.
--   Aplica a todos los roles, también RRHH; solo los procesos internos
--   (sin usuario: cron, importaciones) quedan exentos.
-- Ejecutar en Supabase → SQL Editor (se puede ejecutar más de una vez).
-- ═══════════════════════════════════════════════════════════════

create or replace function public.fn_solo_activos()
  returns trigger language plpgsql security definer set search_path = public as
$$
declare existe boolean; st text; nom text;
begin
  if auth.uid() is null or new.emp_id is null then return new; end if;
  if tg_op = 'UPDATE' and new.emp_id is not distinct from old.emp_id then return new; end if;
  if tg_op = 'INSERT' then
    -- La app guarda con upsert: si la fila ya existe es una actualización
    execute format('select exists (select 1 from public.%I where id = $1)', tg_table_name) into existe using new.id;
    if existe then return new; end if;
  end if;
  select coalesce(e.status, 'activo'), e.name into st, nom from public.empleados e where e.id = new.emp_id;
  if st is not null and st <> 'activo' then
    raise exception 'Solo se registran solicitudes de colaboradores activos: % está %', coalesce(nom, new.emp_id), st
      using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.fn_solo_activos() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['permisos', 'vacaciones', 'incapacidades', 'disciplinarios', 'descuentos', 'solicitudes_cambio',
                           'novedades_area', 'retroalimentaciones', 'capacitacion_asignaciones', 'certificados_externos',
                           'pesv_pruebas', 'comite_miembros'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists trg_solo_activos on public.%I', t);
      execute format('create trigger trg_solo_activos before insert or update of emp_id on public.%I
                        for each row execute function public.fn_solo_activos()', t);
    end if;
  end loop;
end $$;

-- ─── Verificar ───────────────────────────────────────────────
-- select event_object_table from information_schema.triggers where trigger_name = 'trg_solo_activos';
