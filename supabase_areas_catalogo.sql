-- Catálogo de áreas en la base (la app las define en AREAS_SEED, app.js); lo usan
-- gd_lideres() y el correo del buzón para mostrar el nombre del área. Aplicado en producción.
create table if not exists public.areas (
  id   integer primary key,
  name text not null,
  icon text default ''
);
alter table public.areas enable row level security;
drop policy if exists areas_sel on public.areas;
create policy areas_sel on public.areas for select to authenticated using (true);
insert into public.areas (id, name, icon) values
  (1,'Taller & Mecánica','🔧'),(2,'Ventas & Comercial','💼'),(3,'Logística & Transporte','📦'),
  (4,'Tecnología & Sistemas','💻'),(5,'Finanzas & Contabilidad','💰'),(6,'Recursos Humanos','👥'),
  (14,'HSEQ & SIG','🦺'),(7,'Marketing & Medios','📣'),(8,'Financiamiento y Seguros','🛡️'),
  (9,'Legal & Cumplimiento','⚖️'),(10,'Infraestructura','🏗️'),(11,'Academy','🎓'),
  (12,'Operaciones','🚗'),(13,'Gerencia General','📊')
on conflict (id) do update set name = excluded.name, icon = excluded.icon;
select pg_notify('pgrst', 'reload schema');
