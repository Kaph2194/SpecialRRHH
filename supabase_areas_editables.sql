-- ═══════════════════════════════════════════════════════════════
-- SPECIAL RRHH · ÁREAS EDITABLES
-- Antes las áreas solo vivían en el código (AREAS_SEED): un área creada
-- desde la pantalla «Áreas» se perdía al recargar. Ahora el catálogo
-- (nombre, ícono, descripción y cargos) se guarda en public.areas y la
-- app lo carga al iniciar sesión. Solo RRHH crea o edita áreas.
-- ═══════════════════════════════════════════════════════════════

alter table public.areas
  add column if not exists descripcion text default '',
  add column if not exists positions   jsonb not null default '[]'::jsonb,
  add column if not exists activo      boolean not null default true,
  add column if not exists updated_by  text default '',
  add column if not exists updated_at  timestamptz default now();

-- Descripción y cargos actuales del código (solo si aún no tienen)
update public.areas a set descripcion = coalesce(nullif(a.descripcion, ''), s.d),
                          positions   = case when jsonb_array_length(a.positions) = 0 then s.p else a.positions end
  from (values
(1,'Special Pits.','["Director Postventa","Almacenista","Mecánico General","Técnico de Mantenimiento","Jefe de Taller","Auxiliar de Taller","Auxiliar de Lavado","Promotor","Ingeniero Mecanico"]'::jsonb),
(2,'Gestión de ventas y relaciones con clientes.','["Asesor Comercial","Director de Ventas","Lider de ventas","Promotor"]'::jsonb),
(3,'Control Documental, Transporte y Logistica VH.','["Director Transporte","Auxiliar administrativo","Coordinador documental"]'::jsonb),
(4,'Infraestructura TI y soporte tecnológico.','["Desarrollador Full-Stack","Director TI","Soporte TI"]'::jsonb),
(5,'Gestión financiera y contabilidad.','["Contador","Analista Contable","Auxiliar Contable","Coordinador Contable","Gerente Contable","Cajero"]'::jsonb),
(6,'Selección y gestión del talento humano.','["Lider RRHH","Analista RRHH"]'::jsonb),
(14,'Seguridad y salud en el trabajo, calidad y gestión integrada.','["Lider HSEQ","Analista SST","Coordinador HSEQ"]'::jsonb),
(7,'Estrategia de marca y comunicación.','["Director de Marketing","Community Manager","Diseñador Gráfico","Analista Marketing","Director Creativo"]'::jsonb),
(8,'Venta de Seguros y Financiacion.','["Asesor comercial","Gestor de Garantías","Auditor Interno","Director Seguros"]'::jsonb),
(9,'Asesoría jurídica y cumplimiento normativo.','["Abogado","Analista Legal","Abogada Laboralista","Oficial de Cumplimiento"]'::jsonb),
(10,'Mantenimiento de instalaciones y activos.','["Jefe de Mantenimiento","Técnico de Instalaciones","Auxiliar de servicios administrativos","Todero","Electricista"]'::jsonb),
(11,'Desarrollo de competencias y entrenamiento.','["Director de Academy","Instructor Técnico","Capacitador","Formador"]'::jsonb),
(12,'Administración del parque automotriz.','["Director de Operaciones","Coordinador de Operaciones","Lider de Operaciones","Analista de Operaciones","Conductor","Analista de Seguimiento"]'::jsonb),
(13,'Alta dirección y estrategia corporativa.','["Director Ejecutivo","Gerente General","Asistente de Gerencia","Asistente Administrativo","CEO"]'::jsonb)
  ) s(id, d, p)
 where a.id::text = s.id::text;

-- Escritura solo vía RPC (valida y asigna el número del área)
create or replace function public.areas_guardar(p_id integer, p_name text, p_icon text, p_desc text, p_positions jsonb)
returns public.areas language plpgsql security definer set search_path = public as
$$
declare v public.areas; v_nombre text := trim(coalesce(p_name, ''));
        v_pos jsonb;
begin
  if not public.fn_es_rrhh() then raise exception 'Solo Recursos Humanos puede crear o editar áreas'; end if;
  if v_nombre = '' then raise exception 'El área necesita un nombre'; end if;
  if exists (select 1 from areas where lower(name) = lower(v_nombre) and id is distinct from p_id) then
    raise exception 'Ya existe un área llamada %', v_nombre;
  end if;
  -- Cargos: sin vacíos ni repetidos
  select coalesce(jsonb_agg(c order by o), '[]'::jsonb) into v_pos from (
    select distinct on (lower(trim(x))) trim(x) c, min(ord) over (partition by lower(trim(x))) o
      from jsonb_array_elements_text(coalesce(p_positions, '[]'::jsonb)) with ordinality t(x, ord)
     where trim(x) <> '') z;
  if p_id is null then
    insert into areas(id, name, icon, descripcion, positions, updated_by)
    values ((select coalesce(max(id), 0) + 1 from areas), v_nombre, coalesce(nullif(p_icon, ''), '🏢'), coalesce(p_desc, ''), v_pos,
            coalesce((select nombre from perfiles where user_id = auth.uid()), ''))
    returning * into v;
  else
    update areas set name = v_nombre, icon = coalesce(nullif(p_icon, ''), icon), descripcion = coalesce(p_desc, ''),
           positions = v_pos, updated_at = now(),
           updated_by = coalesce((select nombre from perfiles where user_id = auth.uid()), '')
     where id = p_id returning * into v;
    if v.id is null then raise exception 'No se encontró el área %', p_id; end if;
  end if;
  return v;
end $$;
revoke all on function public.areas_guardar(integer, text, text, text, jsonb) from public, anon;
grant execute on function public.areas_guardar(integer, text, text, text, jsonb) to authenticated;

-- Agrega un cargo nuevo al área (al registrar un empleado con «Otro cargo…»)
create or replace function public.areas_agregar_cargo(p_id integer, p_cargo text) returns void
language plpgsql security definer set search_path = public as
$$
begin
  if not public.fn_es_rrhh() then raise exception 'Solo Recursos Humanos puede agregar cargos'; end if;
  if trim(coalesce(p_cargo, '')) = '' then return; end if;
  update areas set positions = positions || to_jsonb(trim(p_cargo)), updated_at = now()
   where id = p_id and not exists (select 1 from jsonb_array_elements_text(positions) x where lower(x) = lower(trim(p_cargo)));
end $$;
revoke all on function public.areas_agregar_cargo(integer, text) from public, anon;
grant execute on function public.areas_agregar_cargo(integer, text) to authenticated;

select pg_notify('pgrst', 'reload schema');
