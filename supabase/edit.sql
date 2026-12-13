-- LumOU Hub: members edit a task's or a subtask's name and details. Run after shops-as-tasks.sql.
create or replace function public.lumou_hub_task_edit(p_id text, p_title text, p_detail text, p_address text, p_phone text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare who text := lumou_hub.member_name(); r jsonb;
begin
  if who is null or coalesce(trim(p_title), '') = '' then return null; end if;
  update lumou_hub.tasks set title = left(trim(p_title), 160), detail = nullif(left(trim(p_detail), 1000), ''),
         address = nullif(left(trim(p_address), 200), ''), phone = nullif(left(trim(p_phone), 30), ''),
         updated_at = now(), updated_by = who
   where id = p_id returning to_jsonb(lumou_hub.tasks.*) into r;
  return r;
end $$;

create or replace function public.lumou_hub_stop_edit(p_id text, p_name text, p_info text, p_address text, p_phone text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare who text := lumou_hub.member_name(); r jsonb;
begin
  if who is null or coalesce(trim(p_name), '') = '' then return null; end if;
  update lumou_hub.task_stops set name = left(trim(p_name), 120), info = nullif(left(trim(p_info), 500), ''),
         address = nullif(left(trim(p_address), 200), ''), phone = nullif(left(trim(p_phone), 30), ''),
         updated_at = now(), updated_by = who
   where id = p_id returning to_jsonb(lumou_hub.task_stops.*) - 'task_id' into r;
  return r;
end $$;

revoke all on function public.lumou_hub_task_edit(text, text, text, text, text) from public, anon;
revoke all on function public.lumou_hub_stop_edit(text, text, text, text, text) from public, anon;
grant execute on function public.lumou_hub_task_edit(text, text, text, text, text) to authenticated;
grant execute on function public.lumou_hub_stop_edit(text, text, text, text, text) to authenticated;
