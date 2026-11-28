-- ═══════════════════════════════════════════════════════════════
-- SPECIAL RRHH · COMITÉ DE LÍDERES
--   · comites: reuniones del comité (fecha, hora, lugar, enlace Meet,
--     invitados, agenda, acta) con su evento de Google Calendar.
--   · comite_compromisos: compromisos con fecha y uno o varios
--     responsables. Estados: pendiente, cumplido, retrasado,
--     reagendado (nueva fecha) e incumplido, con historial.
--   · comite_lideres(): líderes activos con su correo para invitarlos.
--   · Avisos 🔔 automáticos a cada responsable e invitado.
-- Quién hace qué:
--   · Gerencia, Super Admin y Líder de RRHH (secretaría del comité):
--     crean comités y compromisos y cambian estados.
--   · Líderes de área y RRHH: ven todo el comité y reportan avance
--     de los compromisos donde son responsables.
-- Ejecutar en Supabase → SQL Editor (se puede ejecutar más de una vez).
-- ═══════════════════════════════════════════════════════════════

create or replace function public.fn_comite_rol()
  returns text language sql stable security definer set search_path = public as
$$ select rol from public.perfiles where user_id = auth.uid() and coalesce(activo, true) $$;

create or replace function public.fn_comite_admin()
  returns boolean language sql stable security definer set search_path = public as
$$ select coalesce(public.fn_comite_rol() in ('superadmin', 'gerencia', 'lider_rrhh'), false) $$;

create or replace function public.fn_comite_miembro()
  returns boolean language sql stable security definer set search_path = public as
$$ select coalesce(public.fn_comite_rol() in ('superadmin', 'gerencia', 'lider_rrhh', 'analista_rrhh', 'lider_area'), false) $$;

-- ─── Líderes del comité (con correo para las invitaciones) ──
create or replace function public.comite_lideres()
  returns table (user_id uuid, nombre text, email text, rol text, area_id text)
  language plpgsql stable security definer set search_path = public, auth as
$$
begin
  if not public.fn_comite_miembro() then
    raise exception 'Solo los miembros del Comité de Líderes pueden consultar esta lista';
  end if;
  return query
    select p.user_id, coalesce(nullif(p.nombre, ''), u.email::text)::text, u.email::text, p.rol::text, p.area_id::text
      from public.perfiles p join auth.users u on u.id = p.user_id
     where coalesce(p.activo, true) and p.rol in ('gerencia', 'lider_rrhh', 'lider_area')
     order by case p.rol when 'gerencia' then 0 when 'lider_rrhh' then 1 else 2 end, 2;
end $$;
revoke all on function public.comite_lideres() from public, anon;
grant execute on function public.comite_lideres() to authenticated;

-- ─── Comités (reuniones) ────────────────────────────────────
create table if not exists public.comites (
  id              text primary key,
  fecha           date not null,
  hora            time,
  duracion_min    int  not null default 60,
  lugar           text default '',
  enlace          text default '',
  estado          text not null default 'programado' check (estado in ('programado', 'realizado', 'cancelado')),
  agenda          text default '',
  acta            text default '',
  invitados       jsonb not null default '[]'::jsonb,   -- [{user_id, nombre, email}]
  asistentes      jsonb not null default '[]'::jsonb,   -- [user_id]
  gcal_event_id   text,
  gcal_link       text,
  creado_por      text default '',
  creado_por_id   uuid,
  actualizado_por text default '',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists comites_fecha_idx on public.comites (fecha desc);

-- ─── Compromisos ────────────────────────────────────────────
create table if not exists public.comite_compromisos (
  id               text primary key,
  comite_id        text references public.comites(id) on delete set null,
  titulo           text not null,
  descripcion      text default '',
  responsables     jsonb not null default '[]'::jsonb,   -- [{user_id, nombre, email, area_id}]
  responsables_ids uuid[] not null default '{}',
  fecha_compromiso date not null,
  fecha_original   date,
  estado           text not null default 'pendiente'
                   check (estado in ('pendiente', 'cumplido', 'retrasado', 'reagendado', 'incumplido')),
  prioridad        text not null default 'media' check (prioridad in ('alta', 'media', 'baja')),
  avance           text default '',
  historial        jsonb not null default '[]'::jsonb,   -- [{fecha, de, a, por, nota, nueva_fecha}]
  gcal_event_id    text,
  gcal_link        text,
  creado_por       text default '',
  creado_por_id    uuid,
  actualizado_por  text default '',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists comite_comp_fecha_idx on public.comite_compromisos (fecha_compromiso);
create index if not exists comite_comp_comite_idx on public.comite_compromisos (comite_id);
create index if not exists comite_comp_resp_idx on public.comite_compromisos using gin (responsables_ids);

-- ─── Seguridad (RLS) ────────────────────────────────────────
alter table public.comites enable row level security;
alter table public.comite_compromisos enable row level security;

drop policy if exists comites_sel on public.comites;
drop policy if exists comites_ins on public.comites;
drop policy if exists comites_upd on public.comites;
drop policy if exists comites_del on public.comites;
create policy comites_sel on public.comites for select to authenticated using (public.fn_comite_miembro());
create policy comites_ins on public.comites for insert to authenticated with check (public.fn_comite_admin());
create policy comites_upd on public.comites for update to authenticated using (public.fn_comite_admin()) with check (public.fn_comite_admin());
create policy comites_del on public.comites for delete to authenticated using (public.fn_comite_admin());

drop policy if exists ccomp_sel on public.comite_compromisos;
drop policy if exists ccomp_ins on public.comite_compromisos;
drop policy if exists ccomp_upd on public.comite_compromisos;
drop policy if exists ccomp_del on public.comite_compromisos;
create policy ccomp_sel on public.comite_compromisos for select to authenticated using (public.fn_comite_miembro());
create policy ccomp_ins on public.comite_compromisos for insert to authenticated with check (public.fn_comite_admin());
create policy ccomp_upd on public.comite_compromisos for update to authenticated
  using (public.fn_comite_admin() or auth.uid() = any (responsables_ids))
  with check (public.fn_comite_admin() or auth.uid() = any (responsables_ids));
create policy ccomp_del on public.comite_compromisos for delete to authenticated using (public.fn_comite_admin());

-- Un responsable (no administrador) solo puede reportar avance
create or replace function public.fn_ccomp_control()
  returns trigger language plpgsql security definer set search_path = public as
$$
begin
  new.updated_at := now();
  if tg_op = 'INSERT' then
    new.fecha_original := coalesce(new.fecha_original, new.fecha_compromiso);
    select coalesce(array_agg((r->>'user_id')::uuid), '{}') into new.responsables_ids
      from jsonb_array_elements(new.responsables) r where coalesce(r->>'user_id', '') <> '';
    return new;
  end if;
  if auth.uid() is not null and not public.fn_comite_admin() then
    if new.titulo is distinct from old.titulo or new.descripcion is distinct from old.descripcion
       or new.responsables is distinct from old.responsables or new.fecha_compromiso is distinct from old.fecha_compromiso
       or new.estado is distinct from old.estado or new.comite_id is distinct from old.comite_id
       or new.prioridad is distinct from old.prioridad or new.historial is distinct from old.historial
       or new.gcal_event_id is distinct from old.gcal_event_id or new.fecha_original is distinct from old.fecha_original then
      raise exception 'Solo la secretaría del comité (Gerencia o Líder de RRHH) cambia el estado, la fecha o los responsables';
    end if;
  end if;
  new.fecha_original := coalesce(old.fecha_original, old.fecha_compromiso);
  if new.responsables is distinct from old.responsables then
    select coalesce(array_agg((r->>'user_id')::uuid), '{}') into new.responsables_ids
      from jsonb_array_elements(new.responsables) r where coalesce(r->>'user_id', '') <> '';
  else
    new.responsables_ids := old.responsables_ids;
  end if;
  return new;
end $$;
drop trigger if exists trg_ccomp_control on public.comite_compromisos;
create trigger trg_ccomp_control before insert or update on public.comite_compromisos
  for each row execute function public.fn_ccomp_control();

create or replace function public.fn_comites_touch()
  returns trigger language plpgsql as $$ begin new.updated_at := now(); return new; end $$;
drop trigger if exists trg_comites_touch on public.comites;
create trigger trg_comites_touch before update on public.comites
  for each row execute function public.fn_comites_touch();

-- ─── Avisos 🔔 ───────────────────────────────────────────────
create or replace function public.fn_ccomp_avisar()
  returns trigger language plpgsql security definer set search_path = public as
$$
declare tit text; msg text;
begin
  if tg_op = 'INSERT' then
    tit := '🤝 Nuevo compromiso del Comité: ' || new.titulo;
    msg := 'Fecha de entrega: ' || to_char(new.fecha_compromiso, 'DD/MM/YYYY');
  elsif new.estado is distinct from old.estado or new.fecha_compromiso is distinct from old.fecha_compromiso then
    tit := case new.estado
             when 'cumplido'   then '✅ Compromiso cumplido: '
             when 'retrasado'  then '⏰ Compromiso retrasado: '
             when 'reagendado' then '📅 Compromiso reagendado: '
             when 'incumplido' then '❌ Compromiso incumplido: '
             else '🤝 Compromiso actualizado: ' end || new.titulo;
    msg := 'Fecha: ' || to_char(new.fecha_compromiso, 'DD/MM/YYYY');
  elsif new.avance is distinct from old.avance and coalesce(new.avance, '') <> '' then
    insert into public.notificaciones (id, para_rol, titulo, mensaje, tipo, ref_tabla, ref_id, vista, creada_por)
    values ('cc-av-' || new.id || '-' || floor(extract(epoch from now()))::bigint, 'gerencia',
            '📝 Avance de compromiso: ' || new.titulo, left(new.avance, 180), 'comite', 'comite_compromisos', new.id,
            'delegaciones', coalesce(new.actualizado_por, ''))
    on conflict (id) do nothing;
    return new;
  else
    return new;
  end if;
  insert into public.notificaciones (id, para_user_id, titulo, mensaje, tipo, ref_tabla, ref_id, vista, creada_por)
  select 'cc-' || new.id || '-' || new.estado || '-' || new.fecha_compromiso || '-' || u, u, tit, msg, 'comite',
         'comite_compromisos', new.id, 'delegaciones', coalesce(nullif(new.actualizado_por, ''), new.creado_por, '')
    from unnest(new.responsables_ids) u
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists trg_ccomp_avisar on public.comite_compromisos;
create trigger trg_ccomp_avisar after insert or update on public.comite_compromisos
  for each row execute function public.fn_ccomp_avisar();

create or replace function public.fn_comites_avisar()
  returns trigger language plpgsql security definer set search_path = public as
$$
begin
  if tg_op = 'INSERT' or new.fecha is distinct from old.fecha or new.hora is distinct from old.hora
     or (new.estado = 'cancelado' and old.estado <> 'cancelado') then
    insert into public.notificaciones (id, para_user_id, titulo, mensaje, tipo, ref_tabla, ref_id, vista, creada_por)
    select 'cm-' || new.id || '-' || new.estado || '-' || new.fecha || '-' || coalesce(new.hora::text, '') || '-' || (i->>'user_id'),
           (i->>'user_id')::uuid,
           case when new.estado = 'cancelado' then '🚫 Comité de Líderes cancelado'
                when tg_op = 'INSERT' then '🤝 Comité de Líderes programado'
                else '📅 Comité de Líderes reprogramado' end,
           to_char(new.fecha, 'DD/MM/YYYY') || coalesce(' · ' || to_char(new.hora, 'HH24:MI'), '') || coalesce(' · ' || nullif(new.lugar, ''), ''),
           'comite', 'comites', new.id, 'delegaciones', coalesce(nullif(new.actualizado_por, ''), new.creado_por, '')
      from jsonb_array_elements(new.invitados) i
     where coalesce(i->>'user_id', '') <> ''
    on conflict (id) do nothing;
  end if;
  return new;
end $$;
drop trigger if exists trg_comites_avisar on public.comites;
create trigger trg_comites_avisar after insert or update on public.comites
  for each row execute function public.fn_comites_avisar();

-- ─── Verificación rápida (como usuario de Gerencia) ─────────
-- select * from public.comite_lideres();
