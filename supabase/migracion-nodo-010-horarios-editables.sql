-- =====================================================================
-- NODO · Migración 010 · Horarios de los turnos editables desde la app
-- Correr UNA vez en el SQL Editor de Supabase (se puede volver a correr).
--
-- Antes, los horarios estaban escritos en tres lugares (src/config/complejos.ts, la Edge Function
-- atc-nodo y los jobs de cron de la migración 008), y cada cambio había que hacerlo a mano.
-- Ahora viven en la base y se editan desde la pestaña "Horarios" de la app:
--
--   * reservas_nodo_horarios: la lista de horas de inicio de los turnos (una fila por complejo).
--     Lectura pública, tiempo real (todos los dispositivos se enteran al instante).
--   * reservas_nodo_horarios_guardar: la que usa la app para guardar (con la sesión del usuario).
--   * Cron: el job pasa a correr cada 5 minutos y solo llama a la Edge Function cuando falta
--     5 minutos para un turno de la lista vigente (mismo comportamiento que la migración 008,
--     pero sigue solo los horarios que se carguen en la app).
--   * La Edge Function atc-nodo lee los horarios de esta tabla: HAY QUE VOLVER A PUBLICARLA
--     (supabase/functions/atc-nodo/index.ts).
--
-- Los horarios que se cargan acá tienen que ser los mismos horarios de inicio que el club tiene
-- en ATC: la app marca "Ocupado - ATC" todo turno que ATC no muestra como libre.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Tabla (una fila por complejo)
-- ---------------------------------------------------------------------
create table if not exists public.reservas_nodo_horarios (
  complejo         text primary key check (complejo in ('nodo')),
  horas            text[] not null,   -- 'HH:MM', ordenadas, sin repetir
  actualizado      timestamptz not null default now(),
  actualizado_por  text,
  check (cardinality(horas) between 1 and 24),
  check (array_to_string(horas, ',') ~
         '^(?:(?:[01][0-9]|2[0-3]):[0-5][0-9])(?:,(?:[01][0-9]|2[0-3]):[0-5][0-9])*$')
);

alter table public.reservas_nodo_horarios enable row level security;

drop policy if exists "reservas_nodo_horarios lectura publica" on public.reservas_nodo_horarios;
create policy "reservas_nodo_horarios lectura publica"
  on public.reservas_nodo_horarios for select to anon, authenticated using (true);
grant select on table public.reservas_nodo_horarios to anon, authenticated;

-- Horarios de partida (los que pidió el club: mañana 07:30, 09:00, 10:30 y 12:00; tarde desde las 14:30).
-- Si ya hay una fila (porque se volvió a correr la migración) no se toca: manda lo que se cargó en la app.
insert into public.reservas_nodo_horarios (complejo, horas, actualizado_por)
values ('nodo',
        array['07:30','09:00','10:30','12:00','14:30','16:00','17:30','19:00','20:30','22:00'],
        'migración 010')
on conflict (complejo) do nothing;

-- ---------------------------------------------------------------------
-- 2. Guardar desde la app
-- ---------------------------------------------------------------------
drop function if exists public.reservas_nodo_horarios_guardar(uuid, text, text[]);
create function public.reservas_nodo_horarios_guardar(p_token uuid, p_complejo text, p_horas text[])
returns text[]
language plpgsql
security definer
set search_path = public
as $$
declare
  v_nombre text := public.reservas_nodo__sesion(p_token);
  v_horas  text[];
  h        text;
begin
  if p_complejo is distinct from 'nodo' then
    raise exception 'Complejo inválido.' using errcode = '22023';
  end if;
  if p_horas is null or cardinality(p_horas) = 0 then
    raise exception 'Tiene que haber al menos un horario.' using errcode = '22023';
  end if;

  foreach h in array p_horas loop
    if h is null or h !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
      raise exception 'Horario inválido: %. Usá el formato HH:MM.', coalesce(h, '(vacío)') using errcode = '22023';
    end if;
    if substr(h, 4, 2)::int % 5 <> 0 then
      raise exception 'Horario inválido: %. Los minutos tienen que ser múltiplos de 5.', h using errcode = '22023';
    end if;
  end loop;

  select array_agg(x order by x) into v_horas from (select distinct unnest(p_horas) as x) s;
  if cardinality(v_horas) <> cardinality(p_horas) then
    raise exception 'Hay horarios repetidos.' using errcode = '22023';
  end if;
  if cardinality(v_horas) > 24 then
    raise exception 'Como máximo puede haber 24 horarios.' using errcode = '22023';
  end if;

  insert into public.reservas_nodo_horarios (complejo, horas, actualizado, actualizado_por)
  values ('nodo', v_horas, now(), v_nombre)
  on conflict (complejo) do update
     set horas = excluded.horas, actualizado = excluded.actualizado, actualizado_por = excluded.actualizado_por;

  return v_horas;
end;
$$;

revoke all on function public.reservas_nodo_horarios_guardar(uuid, text, text[]) from public;
grant execute on function public.reservas_nodo_horarios_guardar(uuid, text, text[]) to anon, authenticated;

-- ---------------------------------------------------------------------
-- 3. Tiempo real
-- ---------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'reservas_nodo_horarios'
  ) then
    alter publication supabase_realtime add table public.reservas_nodo_horarios;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 4. Cron: sincronizar con ATC 5 minutos antes de cada turno de la lista vigente
--    Requiere pg_cron (ya está activo desde la migración 008).
-- ---------------------------------------------------------------------

-- true si dentro de 5 minutos empieza algún turno (hora argentina; se llama cada 5 minutos)
create or replace function public.reservas_nodo__toca_sincronizar(p_ahora timestamptz default now())
returns boolean
language sql
stable
as $$
  with a as (
    select (extract(hour   from p_ahora at time zone 'America/Argentina/Buenos_Aires')::int * 60
          + (extract(minute from p_ahora at time zone 'America/Argentina/Buenos_Aires')::int / 5) * 5) as min_ahora
  )
  select exists (
    select 1
      from public.reservas_nodo_horarios z, unnest(z.horas) as h, a
     where z.complejo = 'nodo'
       -- minuto del día en que empieza el turno, menos 5 (con vuelta a las 24 hs)
       and ((substr(h, 1, 2)::int * 60 + substr(h, 4, 2)::int) - 5 + 1440) % 1440 = a.min_ahora
  )
$$;

revoke all on function public.reservas_nodo__toca_sincronizar(timestamptz) from public, anon, authenticated;

-- El job de cron llama a esta función: si toca, ejecuta el comando guardado en el job "nodo-atc-http"
-- (la llamada a la Edge Function con el secreto, que se copia de los jobs de la migración 008).
create or replace function public.reservas_nodo_cron_pre_turno()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cmd text;
begin
  if not public.reservas_nodo__toca_sincronizar() then
    return 'no toca';
  end if;
  select command into v_cmd from cron.job where jobname = 'nodo-atc-http';
  if v_cmd is null then
    raise exception 'No encontré el job "nodo-atc-http" con la llamada a la Edge Function. Volvé a correr la migración 010.';
  end if;
  execute v_cmd;
  return 'sincronizado';
end;
$$;

revoke all on function public.reservas_nodo_cron_pre_turno() from public, anon, authenticated;

do $$
declare
  v_cmd text;
  v_id  bigint;
begin
  -- comando con la URL y el secreto: de un job que ya exista (el nuevo "nodo-atc-http" o los de la 008)
  select command into v_cmd
    from cron.job
   where jobname in ('nodo-atc-http', 'nodo-atc-pre-turno-55', 'nodo-atc-pre-turno-25', 'nodo-atc-sincronizar')
   order by case jobname when 'nodo-atc-http' then 0 when 'nodo-atc-pre-turno-55' then 1
                         when 'nodo-atc-pre-turno-25' then 2 else 3 end
   limit 1;

  if v_cmd is null then
    raise exception 'No encontré ningún job de sincronización con ATC (nodo-atc-pre-turno-55 / -25). Revisá: select jobname, schedule from cron.job;';
  end if;

  -- 1) guarda el comando en un job APAGADO (no corre nunca; solo sirve de depósito del comando)
  perform cron.schedule('nodo-atc-http', '0 0 1 1 *', v_cmd);
  select jobid into v_id from cron.job where jobname = 'nodo-atc-http';
  perform cron.alter_job(v_id, active := false);

  -- 2) el job que corre: cada 5 minutos, y la función decide si toca
  perform cron.schedule('nodo-atc-pre-turno', '*/5 * * * *', 'select public.reservas_nodo_cron_pre_turno()');

  -- 3) baja de los jobs fijos de la migración 008 (los horarios ya no están escritos en cron)
  if exists (select 1 from cron.job where jobname = 'nodo-atc-pre-turno-55') then
    perform cron.unschedule('nodo-atc-pre-turno-55');
  end if;
  if exists (select 1 from cron.job where jobname = 'nodo-atc-pre-turno-25') then
    perform cron.unschedule('nodo-atc-pre-turno-25');
  end if;
  if exists (select 1 from cron.job where jobname = 'nodo-atc-sincronizar') then
    perform cron.unschedule('nodo-atc-sincronizar');
  end if;
end;
$$;

-- verificación:
--   * horarios cargados
select complejo, horas, actualizado, actualizado_por from public.reservas_nodo_horarios;
--   * jobs: tienen que quedar "nodo-atc-pre-turno" (activo, */5), "nodo-atc-http" (inactivo) y "limpieza-cron-historial"
select jobid, jobname, schedule, active from cron.job order by jobname;
--   * prueba de la regla: con los horarios de partida da true a las 08:55 y a las 11:55 (hora argentina), y false a las 09:00
select public.reservas_nodo__toca_sincronizar(timestamptz '2026-01-15 08:55-03') as a_las_0855,
       public.reservas_nodo__toca_sincronizar(timestamptz '2026-01-15 11:55-03') as a_las_1155,
       public.reservas_nodo__toca_sincronizar(timestamptz '2026-01-15 09:00-03') as a_las_0900;
