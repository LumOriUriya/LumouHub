-- LumOU Hub: add or delete a business on a tour from the field, and attach photos to a business. Run after hub.sql.
-- Photos go to a PRIVATE storage bucket that only hub members can read or write; the page shows them
-- through short-lived signed URLs. The page shrinks each photo and strips its metadata (GPS) before upload.

alter table lumou_hub.task_stops add column if not exists photos  text[]  not null default '{}';
alter table lumou_hub.task_stops add column if not exists removed boolean not null default false;  -- deleted from the list (kept, can be restored)

-- Is the caller a hub member? (used by the storage policies, which run as the caller)
create or replace function public.lumou_hub_is_member()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select lumou_hub.member_name() is not null; $$;
revoke all on function public.lumou_hub_is_member() from public, anon;
grant execute on function public.lumou_hub_is_member() to authenticated;

-- New business on a tour. Returns the new row, or null when the caller is not a member.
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
          nullif(left(trim(p_info), 500), ''), 'נוסף בשטח', now(), who)
  returning to_jsonb(lumou_hub.task_stops.*) - 'task_id' into r;
  return r;
end $$;

-- Attach (p_add = true) or detach a photo path. Returns the saved row, or null when not a member.
create or replace function public.lumou_hub_stop_photo(p_id text, p_path text, p_add boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare who text := lumou_hub.member_name(); r jsonb;
begin
  if who is null or p_path !~ ('^stops/' || p_id || '/[A-Za-z0-9._-]+$') then return null; end if;
  update lumou_hub.task_stops
     set photos = case when p_add then array_append(array_remove(photos, p_path), p_path) else array_remove(photos, p_path) end,
         updated_at = now(), updated_by = who
   where id = p_id and (not p_add or coalesce(array_length(photos, 1), 0) < 20)
   returning to_jsonb(lumou_hub.task_stops.*) - 'task_id' into r;
  return r;
end $$;

-- Delete a business from the list (p_removed = true) or bring it back. Kept in the table.
create or replace function public.lumou_hub_stop_remove(p_id text, p_removed boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare who text := lumou_hub.member_name(); r jsonb;
begin
  if who is null then return null; end if;
  update lumou_hub.task_stops set removed = coalesce(p_removed, true), updated_at = now(), updated_by = who
   where id = p_id returning to_jsonb(lumou_hub.task_stops.*) - 'task_id' into r;
  return r;
end $$;
revoke all on function public.lumou_hub_stop_remove(text, boolean) from public, anon;
grant execute on function public.lumou_hub_stop_remove(text, boolean) to authenticated;

revoke all on function public.lumou_hub_stop_add(text, text, text, text, text) from public, anon;
revoke all on function public.lumou_hub_stop_photo(text, text, boolean) from public, anon;
grant execute on function public.lumou_hub_stop_add(text, text, text, text, text) to authenticated;
grant execute on function public.lumou_hub_stop_photo(text, text, boolean) to authenticated;

-- Private bucket: images only, 5 MB max.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('lumou-hub', 'lumou-hub', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "lumou hub members read"   on storage.objects;
drop policy if exists "lumou hub members upload" on storage.objects;
drop policy if exists "lumou hub members delete" on storage.objects;
create policy "lumou hub members read" on storage.objects for select to authenticated
  using (bucket_id = 'lumou-hub' and public.lumou_hub_is_member());
create policy "lumou hub members upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'lumou-hub' and public.lumou_hub_is_member() and name like 'stops/%');
create policy "lumou hub members delete" on storage.objects for delete to authenticated
  using (bucket_id = 'lumou-hub' and public.lumou_hub_is_member());
