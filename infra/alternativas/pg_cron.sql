-- ALTERNATIVA a n8n: programar el proceso dentro de Supabase con pg_cron.
-- pg_cron trabaja en UTC. Chile continental es UTC-4 (invierno) y UTC-3 (verano),
-- así que las 00:30 de Santiago son 04:30 UTC en invierno y 03:30 UTC en verano.
-- Se programan AMBAS horas UTC y cada una solo actúa si en Santiago es entre las 00:00 y
-- las 00:59: así exactamente una de las dos corre cada día, en verano y en invierno, sin
-- tocar la configuración cuando cambia la hora. (Además el proceso es idempotente.)
--
-- Requisitos: activar la extensión pg_cron en Supabase (Database › Extensions) y haber
-- configurado el secreto con configurar_secreto_proceso(). Ejecutar en el editor SQL.
-- Reemplaza SECRETO por el mismo valor de PROCESO_PLANIFICACION_SECRETO (no lo subas a Git).

create extension if not exists pg_cron;

select cron.schedule('planificacion-0030-verano',   '30 3 * * *', $$select ejecutar_planificacion_programada('SECRETO') where extract(hour from now() at time zone 'America/Santiago') = 0$$);
select cron.schedule('planificacion-0030-invierno', '30 4 * * *', $$select ejecutar_planificacion_programada('SECRETO') where extract(hour from now() at time zone 'America/Santiago') = 0$$);

-- Revisar:   select * from cron.job_run_details order by start_time desc limit 20;
-- Quitar:    select cron.unschedule('planificacion-0030-verano'); select cron.unschedule('planificacion-0030-invierno');
