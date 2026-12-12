-- ═══════════════════════════════════════════════════════════════
-- SPECIAL RRHH · AVISOS POR CORREO DE COMITÉ, PESV Y KPI
-- Los avisos que la intranet ya crea en `notificaciones` también salen
-- por correo (cola `correo_cola`, Edge Function correo-enviar):
--   · Comité de Líderes: compromisos y tareas delegadas → al responsable
--     y a Gerencia, según a quién vaya el aviso.
--   · PESV: la autoevaluación mensual (avance) → a todos los líderes y a
--     Gerencia; las demás alertas del PESV → a quien va el aviso.
--   · KPI y documentos por área: alertas → al líder del área y a Gerencia.
-- Los avisos del flujo documental (gd_*) no pasan por aquí: ya envían
-- su propio correo desde gd_transicion().
-- Requiere supabase_gestion_documental.sql.
-- ═══════════════════════════════════════════════════════════════

-- Correos corporativos según el destino del aviso
create or replace function public.fn_correos_destino(p_rol text, p_user uuid) returns text[]
  language plpgsql stable security definer set search_path = public as
$$
begin
  if p_user is not null then return public.fn_correos_de_usuarios(array[p_user]); end if;
  if p_rol is null then return '{}'; end if;
  if p_rol = 'gerencia' then return public.fn_correos_gerencia(); end if;
  if p_rol = 'hseq' then return public.fn_correos_hseq(); end if;
  if p_rol = 'rrhh' then
    return public.fn_correos_de_usuarios(array(select user_id from public.perfiles
                                               where rol in ('lider_rrhh', 'analista_rrhh') and activo is not false));
  end if;
  if p_rol like 'area-%' then
    return public.fn_correos_de_usuarios(array(
      select la.user_id from public.lideres_areas la join public.perfiles p on p.user_id = la.user_id
       where la.area_id::text = substr(p_rol, 6) and p.activo is not false));
  end if;
  return '{}';
end $$;

create or replace function public.fn_notif_a_correo() returns trigger
  language plpgsql security definer set search_path = public as
$$
declare para text[]; c text; cuerpo text; ir text; v_asunto text;
begin
  if coalesce(new.ref_tabla, '') not in ('comite_compromisos', 'delegaciones', 'pesv', 'pesv_pruebas', 'pesv_equipos',
                                         'sig_kpis', 'sig_documentos') then
    return new;
  end if;
  if new.para_user_id is null and new.para_rol is null then return new; end if;

  if new.ref_tabla = 'pesv' and new.tipo = 'pesv' then
    -- Autoevaluación mensual: un solo correo a todos los líderes y a Gerencia
    if new.para_rol is distinct from 'gerencia' then return new; end if;
    para := public.fn_correos_lideres();
  else
    para := public.fn_correos_destino(new.para_rol, new.para_user_id);
  end if;
  if coalesce(array_length(para, 1), 0) = 0 then return new; end if;

  v_asunto := left(coalesce(nullif(new.titulo, ''), 'Aviso de la intranet'), 200);
  ir := case when new.ref_tabla in ('comite_compromisos', 'delegaciones') then 'Comité de Líderes'
             when new.ref_tabla like 'pesv%' then 'PESV · Seguridad Vial'
             else 'Procesos y KPI por área' end;
  cuerpo := '<p style="font-size:15px">' || replace(public.fn_html(coalesce(new.mensaje, '')), E'\n', '<br>') || '</p>'
         || '<p style="color:#64748b;font-size:13px">Lo encuentras en la intranet, en <b>' || ir || '</b>.</p>';

  foreach c in array para loop
    -- Evitar el mismo correo repetido en la misma hora
    if not exists (select 1 from public.correo_cola q
                    where q.para = c and q.asunto = v_asunto and q.tipo = 'aviso_' || new.ref_tabla
                      and q.creado > now() - interval '1 hour') then
      perform public.fn_correo_encolar(array[c], v_asunto, v_asunto, cuerpo, 'aviso_' || new.ref_tabla);
    end if;
  end loop;
  return new;
exception when others then
  -- Un problema con el correo nunca debe impedir el aviso en la intranet
  raise warning 'fn_notif_a_correo: %', sqlerrm;
  return new;
end $$;

drop trigger if exists trg_notif_a_correo on public.notificaciones;
create trigger trg_notif_a_correo after insert on public.notificaciones
  for each row execute function public.fn_notif_a_correo();

revoke all on function public.fn_notif_a_correo() from public, anon, authenticated;
revoke all on function public.fn_correos_destino(text, uuid) from public, anon, authenticated;
