-- ═══════════════════════════════════════════════════════════════
-- SPECIAL RRHH — Carga más rápida de la intranet
--
-- Las fotos de los empleados (foto_data, ~30 kB cada una) ya no viajan
-- con la lista de empleados. La app pide solo foto_version y trae las
-- fotos en segundo plano, guardándolas en el navegador: cada foto se
-- descarga una sola vez y solo se vuelve a pedir cuando cambia.
-- ═══════════════════════════════════════════════════════════════

alter table public.empleados add column if not exists foto_version timestamptz;

-- Marca la versión cada vez que cambia la foto
create or replace function public.fn_emp_foto_version()
  returns trigger language plpgsql as
$$
begin
  if tg_op = 'INSERT' or new.foto_data is distinct from old.foto_data then
    new.foto_version := case when new.foto_data is null or new.foto_data = '' then null else clock_timestamp() end;
  end if;
  return new;
end $$;
drop trigger if exists trg_emp_foto_version on public.empleados;
create trigger trg_emp_foto_version before insert or update of foto_data on public.empleados
  for each row execute function public.fn_emp_foto_version();

-- Fotos que ya existen
update public.empleados set foto_version = now()
 where foto_data is not null and foto_data <> '' and foto_version is null;
