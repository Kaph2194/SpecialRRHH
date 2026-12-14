-- ═══════════════════════════════════════════════════════════════
-- SPECIAL RRHH · CORREOS DE GERENCIA, BUZÓN Y CANAL DE DENUNCIAS
--   · correo_grupos: correos que reciben como Gerencia, RRHH o Jurídica
--     además de los perfiles con ese rol (p. ej. la gerente, que tiene
--     rol de líder de área).
--   · Buzón de sugerencias: copia de cada mensaje nuevo a Gerencia y a
--     Recursos Humanos (y al líder del área si va dirigido a un área).
--     Si es anónimo, el correo no muestra quién lo envió.
--   · Canal de denuncias: aviso a Gerencia y a Jurídica. Por
--     confidencialidad el correo NO trae la descripción ni los
--     involucrados: se consultan en la intranet.
-- Requiere supabase_gestion_documental.sql y supabase_correo_avisos.sql.
-- ═══════════════════════════════════════════════════════════════

create table if not exists public.correo_grupos (
  grupo  text not null check (grupo in ('gerencia', 'rrhh', 'juridica')),
  correo text not null,
  nombre text default '',
  primary key (grupo, correo)
);
alter table public.correo_grupos enable row level security;
drop policy if exists correo_grupos_sel on public.correo_grupos;
create policy correo_grupos_sel on public.correo_grupos for select to authenticated using (public.fn_gd_gestiona() or public.fn_rol() = 'superadmin');

insert into public.correo_grupos (grupo, correo, nombre) values
  ('gerencia', 'ceo@specialcar.com.co',     'ROA ARGUELLO EMIRO'),
  ('gerencia', 'gerente@specialcar.com.co', 'BERNAL DUQUE LUISA MARIA')
on conflict do nothing;

-- Correos corporativos registrados en su perfil (no tocan el correo personal)
update public.perfiles set correo_corporativo = 'ceo@specialcar.com.co', correo_corporativo_at = now()
 where nombre = 'ROA ARGUELLO EMIRO' and coalesce(correo_corporativo, '') = '';
update public.perfiles set correo_corporativo = 'gerente@specialcar.com.co', correo_corporativo_at = now()
 where nombre = 'BERNAL DUQUE LUISA MARIA' and coalesce(correo_corporativo, '') = '';

create or replace function public.fn_correos_grupo(p_grupo text) returns text[]
  language sql stable security definer set search_path = public as
$$ select coalesce(array_agg(distinct lower(trim(correo))), '{}') from public.correo_grupos where grupo = p_grupo $$;

-- Gerencia: perfiles con rol gerencia + lista de Gerencia
create or replace function public.fn_correos_gerencia() returns text[]
  language sql stable security definer set search_path = public as
$$ select coalesce(array_agg(distinct c), '{}') from unnest(
     public.fn_correos_de_usuarios(array(select user_id from public.perfiles where rol = 'gerencia' and activo is not false))
     || public.fn_correos_grupo('gerencia')) c $$;

-- Recursos Humanos: líder y analistas de RRHH + lista de RRHH
create or replace function public.fn_correos_rrhh() returns text[]
  language sql stable security definer set search_path = public as
$$ select coalesce(array_agg(distinct c), '{}') from unnest(
     public.fn_correos_de_usuarios(array(select user_id from public.perfiles where rol in ('lider_rrhh', 'analista_rrhh') and activo is not false))
     || public.fn_correos_grupo('rrhh')) c $$;

-- Jurídica: correo corporativo del perfil o, si no tiene, el de su cuenta
-- cuando es del dominio de la empresa; + lista de Jurídica
create or replace function public.fn_correos_juridica() returns text[]
  language sql stable security definer set search_path = public as
$$ select coalesce(array_agg(distinct c), '{}') from unnest(
     array(select lower(trim(coalesce(nullif(p.correo_corporativo, ''), u.email)))
             from public.perfiles p join auth.users u on u.id = p.user_id
            where p.rol = 'juridico' and p.activo is not false
              and public.fn_correo_corporativo_valido(coalesce(nullif(p.correo_corporativo, ''), u.email)))
     || public.fn_correos_grupo('juridica')) c $$;

create or replace function public.fn_correos_destino(p_rol text, p_user uuid) returns text[]
  language plpgsql stable security definer set search_path = public as
$$
begin
  if p_user is not null then return public.fn_correos_de_usuarios(array[p_user]); end if;
  if p_rol is null then return '{}'; end if;
  if p_rol = 'gerencia' then return public.fn_correos_gerencia(); end if;
  if p_rol = 'hseq' then return public.fn_correos_hseq(); end if;
  if p_rol = 'rrhh' then return public.fn_correos_rrhh(); end if;
  if p_rol like 'area-%' then
    return public.fn_correos_de_usuarios(array(
      select la.user_id from public.lideres_areas la join public.perfiles p on p.user_id = la.user_id
       where la.area_id::text = substr(p_rol, 6) and p.activo is not false));
  end if;
  return '{}';
end $$;

-- Los líderes incluyen también la lista de Gerencia
create or replace function public.fn_correos_lideres() returns text[]
  language sql stable security definer set search_path = public as
$$ select coalesce(array_agg(distinct c), '{}') from unnest(
     array(select lower(trim(correo_corporativo)) from public.perfiles
            where activo is not false and rol in ('lider_area', 'lider_rrhh', 'gerencia')
              and coalesce(trim(correo_corporativo), '') like '%_@_%')
     || public.fn_correos_grupo('gerencia')) c $$;

-- ─── Buzón de sugerencias ────────────────────────────────────
create or replace function public.fn_buzon_a_correo() returns trigger
  language plpgsql security definer set search_path = public as
$$
declare para text[]; area text; quien text; cuerpo text; v_asunto text;
begin
  para := public.fn_correos_gerencia() || public.fn_correos_rrhh();
  if new.destino = 'area' and new.destino_area_id is not null then
    para := para || public.fn_correos_destino('area-' || new.destino_area_id::text, null);
    select name into area from public.areas where id::text = new.destino_area_id::text;
  end if;
  select coalesce(array_agg(distinct c), '{}') into para from unnest(para) c;
  if coalesce(array_length(para, 1), 0) = 0 then return new; end if;

  quien := case when coalesce(new.anonimo, false) then 'Anónimo' else coalesce(nullif(new.remitente, ''), 'Colaborador') end;
  v_asunto := '📬 Buzón · ' || initcap(coalesce(nullif(new.categoria, ''), 'mensaje')) || ': ' || coalesce(nullif(new.asunto, ''), 'Sin asunto');
  cuerpo := '<table style="font-size:14px;border-collapse:collapse;margin-bottom:12px">'
         || '<tr><td style="color:#64748b;padding:2px 12px 2px 0">De</td><td><b>' || public.fn_html(quien) || '</b></td></tr>'
         || '<tr><td style="color:#64748b;padding:2px 12px 2px 0">Tipo</td><td>' || public.fn_html(coalesce(new.categoria, '')) || '</td></tr>'
         || '<tr><td style="color:#64748b;padding:2px 12px 2px 0">Para</td><td>' || public.fn_html(
              case when new.destino = 'area' then 'Área ' || coalesce(area, '') when new.destino = 'gerencia' then 'Gerencia'
                   when new.destino = 'hseq' then 'HSEQ' else 'Recursos Humanos' end) || '</td></tr>'
         || case when coalesce(new.prioridad, '') not in ('', 'normal', 'baja') then
              '<tr><td style="color:#64748b;padding:2px 12px 2px 0">Prioridad</td><td><b style="color:#b91c1c">' || public.fn_html(new.prioridad) || '</b></td></tr>' else '' end
         || '</table><div style="background:#f8fafc;border-left:3px solid #111f4d;padding:10px 12px;white-space:pre-wrap">'
         || public.fn_html(coalesce(new.mensaje, '')) || '</div>'
         || case when coalesce(new.archivo_nombre, '') <> '' then '<p style="font-size:13px">📎 Trae un adjunto (' || public.fn_html(new.archivo_nombre) || '): se ve en la intranet.</p>' else '' end
         || '<p style="color:#64748b;font-size:13px">Copia para Gerencia y Recursos Humanos. Se responde desde la intranet, en <b>Buzón</b>.</p>';
  perform public.fn_correo_encolar(para, v_asunto, 'Nuevo mensaje en el buzón de sugerencias', cuerpo, 'buzon');
  return new;
exception when others then
  raise warning 'fn_buzon_a_correo: %', sqlerrm;
  return new;
end $$;

drop trigger if exists trg_buzon_a_correo on public.buzon_mensajes;
create trigger trg_buzon_a_correo after insert on public.buzon_mensajes
  for each row execute function public.fn_buzon_a_correo();

-- ─── Canal de denuncias ──────────────────────────────────────
create or replace function public.fn_denuncia_a_correo() returns trigger
  language plpgsql security definer set search_path = public as
$$
declare para text[]; cuerpo text;
begin
  select coalesce(array_agg(distinct c), '{}') into para
    from unnest(public.fn_correos_gerencia() || public.fn_correos_juridica()) c;
  if coalesce(array_length(para, 1), 0) = 0 then return new; end if;
  cuerpo := '<p>Se recibió una nueva denuncia en el <b>Canal de Denuncias</b>.</p>'
         || '<table style="font-size:14px;border-collapse:collapse;margin-bottom:12px">'
         || '<tr><td style="color:#64748b;padding:2px 12px 2px 0">Tipo</td><td><b>' || public.fn_html(coalesce(nullif(new.tipo, ''), 'Sin tipo')) || '</b></td></tr>'
         || '<tr><td style="color:#64748b;padding:2px 12px 2px 0">Recibida</td><td>' || to_char(coalesce(new.created_at, now()) at time zone 'America/Bogota', 'DD/MM/YYYY HH24:MI') || '</td></tr>'
         || '<tr><td style="color:#64748b;padding:2px 12px 2px 0">Reportante</td><td>' || case when coalesce(new.anonimo, false) then 'Anónimo' else 'Identificado' end || '</td></tr>'
         || '</table>'
         || '<p style="background:#fef3c7;padding:10px;border-radius:6px;font-size:13px">🔒 Por confidencialidad, la descripción y las personas involucradas no se envían por correo. Consúltalas en la intranet, en <b>Canal de Denuncias</b>.</p>';
  perform public.fn_correo_encolar(para, '🔒 Nueva denuncia recibida · ' || coalesce(nullif(new.tipo, ''), 'Canal de denuncias'),
                                   'Nueva denuncia recibida', cuerpo, 'denuncia');
  return new;
exception when others then
  raise warning 'fn_denuncia_a_correo: %', sqlerrm;
  return new;
end $$;

drop trigger if exists trg_denuncia_a_correo on public.denuncias;
create trigger trg_denuncia_a_correo after insert on public.denuncias
  for each row execute function public.fn_denuncia_a_correo();

revoke all on function public.fn_buzon_a_correo(), public.fn_denuncia_a_correo() from public, anon, authenticated;
revoke all on function public.fn_correos_grupo(text), public.fn_correos_rrhh(), public.fn_correos_juridica(),
                       public.fn_correos_gerencia(), public.fn_correos_lideres(), public.fn_correos_destino(text, uuid)
  from public, anon, authenticated;
