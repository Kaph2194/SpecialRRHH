-- ═══════════════════════════════════════════════════════════════
-- SPECIAL RRHH · VACANTES Y CANDIDATOS
--   · vacantes: compartidas por todos los usuarios (antes solo vivían
--     en el navegador de quien las creaba). Estados: abierta, cerrada,
--     archivada.
--   · candidatos.vacante_id: cada candidato se asocia a una vacante.
--     Un candidato sin vacante queda archivado automáticamente.
--     Al cerrar o archivar una vacante, sus candidatos en proceso
--     quedan archivados.
--   · candidatos.evaluacion: la evaluación (lista de chequeo) frente a
--     la vacante queda guardada.
-- Ejecutar en Supabase → SQL Editor (se puede ejecutar más de una vez).
-- ═══════════════════════════════════════════════════════════════

create table if not exists public.vacantes (
  id              text primary key,
  area_id         integer,
  cargo           text not null,
  empresa_id      text,
  total           integer not null default 1 check (total > 0),
  descripcion     text default '',
  requisitos      text default '',
  salario         text default '',
  modalidad       text default '',
  estado          text not null default 'abierta' check (estado in ('abierta', 'cerrada', 'archivada')),
  fecha_apertura  date not null default current_date,
  fecha_limite    date,
  fecha_cierre    date,
  motivo_cierre   text default '',
  creado_por      text default '',
  actualizado_por text default '',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists vacantes_estado_idx on public.vacantes (estado);

alter table public.vacantes enable row level security;
drop policy if exists vac_sel on public.vacantes;
drop policy if exists vac_wri on public.vacantes;
create policy vac_sel on public.vacantes for select to authenticated
  using (public.fn_lee_todo() or public.fn_rol() = 'lider_area');
create policy vac_wri on public.vacantes for all to authenticated
  using (public.fn_es_rrhh()) with check (public.fn_es_rrhh());

-- ─── Candidatos: vacante, evaluación y motivo de archivo ────
alter table public.candidatos add column if not exists vacante_id     text references public.vacantes(id) on delete set null;
alter table public.candidatos add column if not exists evaluacion     jsonb;
alter table public.candidatos add column if not exists cv_name        text;
alter table public.candidatos add column if not exists motivo_archivo text default '';
alter table public.candidatos add column if not exists evaluado_por   text;
alter table public.candidatos add column if not exists evaluado_at    timestamptz;
create index if not exists candidatos_vacante_idx on public.candidatos (vacante_id);

-- Sin vacante → archivado. Asociado a una vacante cerrada/archivada → archivado.
create or replace function public.fn_candidato_vacante()
  returns trigger language plpgsql security definer set search_path = public as
$$
declare est text;
begin
  if new.vacante_id is null then
    if coalesce(new.status, '') not in ('archivado', 'contratado') then
      new.status := 'archivado';
      new.motivo_archivo := 'Sin vacante asociada';
    end if;
    return new;
  end if;
  select estado into est from public.vacantes where id = new.vacante_id;
  if est is distinct from 'abierta' and coalesce(new.status, '') in ('pendiente', 'evaluacion', 'apto', 'no_apto')
     and (tg_op = 'INSERT' or old.vacante_id is distinct from new.vacante_id) then
    new.status := 'archivado';
    new.motivo_archivo := 'La vacante está ' || coalesce(est, 'cerrada');
  end if;
  if coalesce(new.status, '') <> 'archivado' then new.motivo_archivo := ''; end if;
  return new;
end $$;
drop trigger if exists trg_candidato_vacante on public.candidatos;
create trigger trg_candidato_vacante before insert or update on public.candidatos
  for each row execute function public.fn_candidato_vacante();

-- Fechas de cierre / reapertura
create or replace function public.fn_vacante_estado()
  returns trigger language plpgsql security definer set search_path = public as
$$
begin
  new.updated_at := now();
  if new.estado <> 'abierta' and old.estado = 'abierta' then
    new.fecha_cierre := coalesce(new.fecha_cierre, current_date);
  elsif new.estado = 'abierta' and old.estado <> 'abierta' then
    new.fecha_cierre := null; new.motivo_cierre := '';
  end if;
  return new;
end $$;
drop trigger if exists trg_vacante_estado on public.vacantes;
create trigger trg_vacante_estado before update on public.vacantes
  for each row execute function public.fn_vacante_estado();

-- Vacante cerrada o archivada → sus candidatos en proceso quedan archivados
create or replace function public.fn_vacante_archiva_candidatos()
  returns trigger language plpgsql security definer set search_path = public as
$$
begin
  if new.estado <> 'abierta' and old.estado = 'abierta' then
    update public.candidatos
       set status = 'archivado',
           motivo_archivo = 'Vacante ' || new.estado || coalesce(' · ' || nullif(new.motivo_cierre, ''), '')
     where vacante_id = new.id and status in ('pendiente', 'evaluacion', 'apto', 'no_apto');
  end if;
  return new;
end $$;
drop trigger if exists trg_vacante_archiva on public.vacantes;
create trigger trg_vacante_archiva after update on public.vacantes
  for each row execute function public.fn_vacante_archiva_candidatos();

-- Candidatos existentes sin vacante → archivados
update public.candidatos set status = 'archivado', motivo_archivo = 'Sin vacante asociada'
 where vacante_id is null and coalesce(status, '') not in ('archivado', 'contratado');

select pg_notify('pgrst', 'reload schema');
