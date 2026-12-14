-- ═══════════════════════════════════════════════════════════════
-- SPECIAL RRHH · FICHA DEL EMPLEADO
--   · Datos personales y de emergencia (vienen de la Base Maestra).
--   · mi_password_es_cedula(): al iniciar sesión la app pregunta si la
--     contraseña sigue siendo la cédula; si es así, obliga a cambiarla.
--   · perfiles_cargo: los perfiles de cargo pasan del navegador
--     (localStorage) a la base, para que todos vean los mismos.
-- ═══════════════════════════════════════════════════════════════

alter table public.empleados
  add column if not exists fecha_nacimiento               text,
  add column if not exists estado_civil                   text,
  add column if not exists num_hijos                      integer,
  add column if not exists personas_a_cargo               integer,
  add column if not exists contacto_emergencia_nombre     text,
  add column if not exists contacto_emergencia_tel        text,
  add column if not exists contacto_emergencia_parentesco text,
  add column if not exists jefe_inmediato                 text,
  add column if not exists jornada                        text;

-- ¿La contraseña del usuario actual sigue siendo su número de cédula?
create or replace function public.mi_password_es_cedula() returns boolean
  language plpgsql stable security definer set search_path = public, extensions as
$$
declare h text; c text[];
begin
  if auth.uid() is null then return false; end if;
  select encrypted_password into h from auth.users where id = auth.uid();
  if coalesce(h, '') = '' then return false; end if;
  select array_remove(array[regexp_replace(coalesce(p.cedula, ''), '\D', '', 'g'),
                            regexp_replace(coalesce(e.cedula, ''), '\D', '', 'g')], '')
    into c
    from public.perfiles p left join public.empleados e on e.id = p.emp_id
   where p.user_id = auth.uid();
  if c is null then return false; end if;
  return exists (select 1 from unnest(c) x where length(x) >= 4 and extensions.crypt(x, h) = h);
end $$;
revoke all on function public.mi_password_es_cedula() from public, anon;
grant execute on function public.mi_password_es_cedula() to authenticated;

-- Marca de una vez a quienes hoy tienen la cédula como contraseña
update public.perfiles p set debe_cambiar_password = true
  from auth.users u
 where u.id = p.user_id and coalesce(p.debe_cambiar_password, false) = false
   and coalesce(u.encrypted_password, '') <> ''
   and exists (select 1 from unnest(array_remove(array[
                 regexp_replace(coalesce(p.cedula, ''), '\D', '', 'g'),
                 regexp_replace(coalesce((select e.cedula from public.empleados e where e.id = p.emp_id), ''), '\D', '', 'g')], '')) x
               where length(x) >= 4 and extensions.crypt(x, u.encrypted_password) = u.encrypted_password);

-- ─── Perfiles de cargo ───────────────────────────────────────
create table if not exists public.perfiles_cargo (
  cargo       text primary key,
  datos       jsonb not null default '{}'::jsonb,
  updated_by  text default '',
  updated_at  timestamptz default now()
);
alter table public.perfiles_cargo enable row level security;
drop policy if exists pc_sel on public.perfiles_cargo;
drop policy if exists pc_wri on public.perfiles_cargo;
grant select, insert, update, delete on public.perfiles_cargo to authenticated;
create policy pc_sel on public.perfiles_cargo for select to authenticated using (true);
create policy pc_wri on public.perfiles_cargo for all to authenticated
  using (public.fn_es_rrhh()) with check (public.fn_es_rrhh());

select pg_notify('pgrst', 'reload schema');
