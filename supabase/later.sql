-- LumOU Hub: a task can be put aside for later ("עתידי"). Run after edit.sql.
alter table lumou_hub.tasks add column if not exists later boolean not null default false;

create or replace function public.lumou_hub_task_later(p_id text, p_later boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare who text := lumou_hub.member_name(); r jsonb;
begin
  if who is null then return null; end if;
  update lumou_hub.tasks set later = coalesce(p_later, false), updated_at = now(), updated_by = who
   where id = p_id returning to_jsonb(lumou_hub.tasks.*) into r;
  return r;
end $$;

revoke all on function public.lumou_hub_task_later(text, boolean) from public, anon;
grant execute on function public.lumou_hub_task_later(text, boolean) to authenticated;
