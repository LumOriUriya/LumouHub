-- LumOU Hub: subtasks under subtasks (any depth). Run after tasks-more.sql.
alter table lumou_hub.task_stops add column if not exists parent_id text references lumou_hub.task_stops(id) on delete cascade;

drop function if exists public.lumou_hub_stop_add(text, text, text, text, text);
create or replace function public.lumou_hub_stop_add(p_task_id text, p_name text, p_address text, p_phone text, p_info text, p_parent_id text default null)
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
  if p_parent_id is not null and not exists (select 1 from lumou_hub.task_stops x where x.id = p_parent_id and x.task_id = p_task_id) then return null; end if;
  insert into lumou_hub.task_stops (id, task_id, parent_id, sort, name, address, phone, info, tag, updated_at, updated_by)
  values ('u-' || substr(md5(random()::text || clock_timestamp()::text), 1, 12), p_task_id, p_parent_id,
          coalesce((select max(sort) from lumou_hub.task_stops where task_id = p_task_id), 0) + 10,
          left(trim(p_name), 120), nullif(left(trim(p_address), 200), ''), nullif(left(trim(p_phone), 30), ''),
          nullif(left(trim(p_info), 500), ''),
          case when coalesce(trim(p_address), '') <> '' or coalesce(trim(p_phone), '') <> '' then 'נוסף בשטח' end, now(), who)
  returning to_jsonb(lumou_hub.task_stops.*) - 'task_id' into r;
  return r;
end $$;
revoke all on function public.lumou_hub_stop_add(text, text, text, text, text, text) from public, anon;
grant execute on function public.lumou_hub_stop_add(text, text, text, text, text, text) to authenticated;
