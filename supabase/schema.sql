-- ─────────────────────────────────────────────────────────────────────────────
-- Aula · sincronización entre dispositivos (Supabase, plan gratuito)
--
-- Cómo usarlo: en tu proyecto de Supabase abre «SQL Editor», pega TODO este
-- archivo y pulsa «Run». Se puede ejecutar más de una vez sin problema.
--
-- Qué crea:
--   · La tabla `planner_records`: una fila por cada registro de la app
--     (tarea, asignatura, nota…), guardada tal cual en JSON.
--   · Seguridad por filas (RLS): cada persona solo puede ver y modificar
--     sus propias filas. Por eso la clave «anon / publishable» puede ser pública.
--   · La función `planner_push`: guarda un lote de registros y solo acepta la
--     versión más reciente de cada uno («gana la última modificación»).
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists public.planner_records (
  user_id           uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  collection        text        not null,
  id                text        not null,
  data              jsonb,
  deleted           boolean     not null default false,
  -- Fecha de la última modificación en el dispositivo (milisegundos).
  client_updated_at bigint      not null,
  -- Fecha en la que el servidor guardó la fila (cursor de sincronización).
  updated_at        timestamptz not null default clock_timestamp(),
  primary key (user_id, collection, id)
);

create index if not exists planner_records_user_updated_idx
  on public.planner_records (user_id, updated_at);

alter table public.planner_records enable row level security;

drop policy if exists "planner_records_select_own" on public.planner_records;
create policy "planner_records_select_own" on public.planner_records
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "planner_records_insert_own" on public.planner_records;
create policy "planner_records_insert_own" on public.planner_records
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "planner_records_update_own" on public.planner_records;
create policy "planner_records_update_own" on public.planner_records
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "planner_records_delete_own" on public.planner_records;
create policy "planner_records_delete_own" on public.planner_records
  for delete to authenticated
  using ((select auth.uid()) = user_id);

revoke all on public.planner_records from anon;
grant select, insert, update, delete on public.planner_records to authenticated;

-- Guarda un lote de registros. Se ejecuta con los permisos de quien llama
-- (security invoker), así que la seguridad por filas sigue aplicándose.
create or replace function public.planner_push(rows jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  affected integer;
begin
  if (select auth.uid()) is null then
    raise exception 'No has iniciado sesión' using errcode = '28000';
  end if;

  insert into public.planner_records as r
    (user_id, collection, id, data, deleted, client_updated_at, updated_at)
  select
    (select auth.uid()),
    x.collection,
    x.id,
    case when coalesce(x.deleted, false) then null else x.data end,
    coalesce(x.deleted, false),
    x.client_updated_at,
    clock_timestamp()
  from jsonb_to_recordset(rows)
    as x(collection text, id text, data jsonb, deleted boolean, client_updated_at bigint)
  where x.collection is not null
    and x.id is not null
    and x.client_updated_at is not null
  on conflict (user_id, collection, id) do update
    set data              = excluded.data,
        deleted           = excluded.deleted,
        client_updated_at = excluded.client_updated_at,
        updated_at        = clock_timestamp()
    -- Solo se sobrescribe si lo que llega es más reciente que lo guardado.
    where excluded.client_updated_at > r.client_updated_at;

  get diagnostics affected = row_count;
  return affected;
end;
$$;

revoke all on function public.planner_push(jsonb) from public, anon;
grant execute on function public.planner_push(jsonb) to authenticated;

-- Limpieza opcional: borra definitivamente los registros eliminados hace más de
-- 6 meses (las «lápidas» que permiten propagar los borrados). Ejecútalo a mano
-- de vez en cuando si quieres liberar espacio:
--
--   delete from public.planner_records
--   where deleted and updated_at < now() - interval '6 months';
