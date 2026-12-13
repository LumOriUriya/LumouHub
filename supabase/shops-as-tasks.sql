-- LumOU Hub: no "tour" tasks. Every shop is a task of its own (with its address, phone, rating, note, photos),
-- and it can have subtasks. Run after subtasks-nest.sql.
alter table lumou_hub.tasks add column if not exists address text;
alter table lumou_hub.tasks add column if not exists city    text;
alter table lumou_hub.tasks add column if not exists phone   text;
alter table lumou_hub.tasks add column if not exists rating  numeric(2,1);
alter table lumou_hub.tasks add column if not exists reviews int;
alter table lumou_hub.tasks add column if not exists tag     text;
alter table lumou_hub.tasks add column if not exists photos  text[] not null default '{}';

-- Each shop on a tour becomes a task (same id, so its photos stay where they are); the tour is removed.
insert into lumou_hub.tasks (id, day, sort, title, detail, address, city, phone, rating, reviews, tag, done, note, photos, updated_at, updated_by)
select x.id, t.day, t.sort * 100 + x.sort, x.name, x.info, x.address, nullif(trim(split_part(t.title, '·', 2)), ''),
       x.phone, x.rating, x.reviews, x.tag, x.visited, x.note, x.photos, now(), 'מעבר'
  from lumou_hub.task_stops x join lumou_hub.tasks t on t.id = x.task_id
 where t.id in ('sun-raanana', 'sun-kfarsaba', 'sun-hod', 'sun-herzliya', 'givatayim') and not x.removed and x.parent_id is null
on conflict (id) do nothing;
update lumou_hub.tasks set removed = true where id in ('sun-raanana', 'sun-kfarsaba', 'sun-hod', 'sun-herzliya', 'givatayim');

-- Photos on a task (same rules as on a subtask).
create or replace function public.lumou_hub_task_photo(p_id text, p_path text, p_add boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare who text := lumou_hub.member_name(); r jsonb;
begin
  if who is null or p_path !~ ('^stops/' || p_id || '/[A-Za-z0-9._-]+$') then return null; end if;
  update lumou_hub.tasks
     set photos = case when p_add then array_append(array_remove(photos, p_path), p_path) else array_remove(photos, p_path) end,
         updated_at = now(), updated_by = who
   where id = p_id and (not p_add or coalesce(array_length(photos, 1), 0) < 20)
   returning to_jsonb(lumou_hub.tasks.*) into r;
  return r;
end $$;
revoke all on function public.lumou_hub_task_photo(text, text, boolean) from public, anon;
grant execute on function public.lumou_hub_task_photo(text, text, boolean) to authenticated;
