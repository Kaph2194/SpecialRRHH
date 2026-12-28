-- ═══════════════════════════════════════════════════════════════
-- SPECIAL RRHH — Gerencia gestiona todo lo de personal
--
-- Gerencia ve todos los empleados, da el visto bueno a todos los
-- permisos y hace toda la gestión de personal (empleados, nómina,
-- vacaciones, incapacidades, disciplinarios, vacantes, áreas, líderes,
-- cuentas de acceso…), igual que Recursos Humanos.
--
-- En la bodega documental, la gestión documental del SIG, el PESV,
-- HSEQ y los KPI de las áreas solo consulta: ve la evaluación y las
-- alertas, pero no edita. (Esas funciones no usan fn_es_rrhh, salvo
-- la bodega, que aquí se excluye de forma explícita.)
-- ═══════════════════════════════════════════════════════════════

-- 1. Gestión de personal: todas las políticas de escritura de RRHH
create or replace function public.fn_es_rrhh()
  returns boolean language sql stable security definer set search_path = public as
$$ select public.fn_rol() in ('superadmin', 'analista_rrhh', 'lider_rrhh', 'juridico', 'gerencia') $$;

-- 2. Bodega documental: Gerencia solo consulta
create or replace function public.fn_bodega_carga()
  returns boolean language sql stable security definer set search_path = public as
$$
  select (public.fn_es_rrhh() and public.fn_rol() <> 'gerencia')
      or coalesce(public.fn_rol() = 'lider_area' and public.fn_es_mi_area('14'), false)
      or public.fn_tiene_acceso('bodega:cargar') or public.fn_tiene_acceso('bodega:editar')
$$;
create or replace function public.fn_bodega_edita()
  returns boolean language sql stable security definer set search_path = public as
$$ select (public.fn_es_rrhh() and public.fn_rol() <> 'gerencia') or public.fn_tiene_acceso('bodega:editar') $$;

-- 3. Expedientes disciplinarios, líderes de área y cuentas de acceso
create or replace function public.fn_gestiona_expediente_disc()
  returns boolean language sql stable security definer set search_path = public as
$$
  select exists (
    select 1 from public.perfiles
     where user_id = auth.uid()
       and rol in ('superadmin', 'analista_rrhh', 'lider_rrhh', 'gerencia')
       and coalesce(activo, true))
$$;
create or replace function public.fn_lider_gestiona()
  returns boolean language sql stable security definer set search_path = public as
$$ select coalesce(public.fn_lider_rol() in ('superadmin', 'lider_rrhh', 'analista_rrhh', 'gerencia'), false) $$;
create or replace function public.fn_puede_restablecer_password()
  returns boolean language sql stable security definer set search_path = public as
$$ select public.fn_rol() in ('superadmin', 'analista_rrhh', 'lider_rrhh', 'gerencia') $$;
