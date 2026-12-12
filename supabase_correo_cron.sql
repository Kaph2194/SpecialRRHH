-- ═══════════════════════════════════════════════════════════════
-- SPECIAL RRHH · ENVÍO PROGRAMADO DE CORREOS
-- Cada 15 minutos: arma el resumen de cambios de PESV, HSEQ y
-- documentación (fn_correo_armar_resumen) y llama a la Edge Function
-- correo-enviar para despachar la cola.
--
-- Requiere, una sola vez, la clave compartida en el Vault con el
-- nombre 'correo_cron_key' y el mismo valor en el secreto
-- CORREO_CRON_KEY de la Edge Function. No se guarda en este archivo.
--   select vault.create_secret(encode(gen_random_bytes(24), 'hex'), 'correo_cron_key');
-- ═══════════════════════════════════════════════════════════════

create extension if not exists pg_net;

create or replace function public.fn_correo_ciclo() returns void
  language plpgsql security definer set search_path = public, extensions as
$$
declare clave text;
begin
  perform public.fn_correo_armar_resumen();
  if not exists (select 1 from public.correo_cola where estado = 'pendiente' and intentos < 5) then return; end if;
  select decrypted_secret into clave from vault.decrypted_secrets where name = 'correo_cron_key';
  if clave is null then return; end if;
  perform net.http_post(
    url     := 'https://qivcmhjlmbgeeajfuxyv.supabase.co/functions/v1/correo-enviar',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-key', clave),
    body    := '{}'::jsonb,
    timeout_milliseconds := 60000);
end $$;
revoke all on function public.fn_correo_ciclo() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'correo-sig';
select cron.schedule('correo-sig', '*/15 * * * *', 'select public.fn_correo_ciclo()');
