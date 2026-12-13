-- LumOU Hub: members create tasks and delete them (kept in the table, can be restored). Run after stops-add.sql.
alter table lumou_hub.tasks add column if not exists removed boolean not null default false;

create or replace function public.lumou_hub_task_add(p_title text, p_detail text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare who text := lumou_hub.member_name(); r jsonb;
begin
  if who is null or coalesce(trim(p_title), '') = '' then return null; end if;
  insert into lumou_hub.tasks (id, day, sort, title, detail, updated_at, updated_by)
  values ('t-' || substr(md5(random()::text || clock_timestamp()::text), 1, 12), (now() at time zone 'Asia/Jerusalem')::date,
          coalesce((select max(sort) from lumou_hub.tasks), 0) + 10, left(trim(p_title), 160),
          nullif(left(trim(p_detail), 1000), ''), now(), who)
  returning to_jsonb(lumou_hub.tasks.*) || jsonb_build_object('stops', '[]'::jsonb) into r;
  return r;
end $$;

create or replace function public.lumou_hub_task_remove(p_id text, p_removed boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare who text := lumou_hub.member_name(); r jsonb;
begin
  if who is null then return null; end if;
  update lumou_hub.tasks set removed = coalesce(p_removed, true), updated_at = now(), updated_by = who
   where id = p_id returning to_jsonb(lumou_hub.tasks.*) into r;
  return r;
end $$;

-- Subtasks added from the page: the "נוסף בשטח" label only when it is a business (has an address or phone).
create or replace function public.lumou_hub_stop_add(p_task_id text, p_name text, p_address text, p_phone text, p_info text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare who text := lumou_hub.member_name(); r jsonb;
begin
  if who is null or coalesce(trim(p_name), '') = '' then return null; end if;
  if not exists (select 1 from lumou_hub.tasks t where t.id = p_task_id) then return null; end if;
  insert into lumou_hub.task_stops (id, task_id, sort, name, address, phone, info, tag, updated_at, updated_by)
  values ('u-' || substr(md5(random()::text || clock_timestamp()::text), 1, 12), p_task_id,
          coalesce((select max(sort) from lumou_hub.task_stops where task_id = p_task_id), 0) + 10,
          left(trim(p_name), 120), nullif(left(trim(p_address), 200), ''), nullif(left(trim(p_phone), 30), ''),
          nullif(left(trim(p_info), 500), ''),
          case when coalesce(trim(p_address), '') <> '' or coalesce(trim(p_phone), '') <> '' then 'נוסף בשטח' end, now(), who)
  returning to_jsonb(lumou_hub.task_stops.*) - 'task_id' into r;
  return r;
end $$;

revoke all on function public.lumou_hub_task_add(text, text) from public, anon;
revoke all on function public.lumou_hub_task_remove(text, boolean) from public, anon;
grant execute on function public.lumou_hub_task_add(text, text) to authenticated;
grant execute on function public.lumou_hub_task_remove(text, boolean) to authenticated;
