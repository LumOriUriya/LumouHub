-- LumOU Hub: the "סיכומי שיחות" tab (call summaries). Run after hub.sql.
-- Rows live only here in the DB, never in the page source (the repo is public): seed them from a local
-- file, not from this one. The table is unreachable through the API; members read it through
-- public.lumou_hub_calls() and write their note through public.lumou_hub_call_save().
create table if not exists lumou_hub.calls (
  id          text primary key,
  call_date   date not null,
  sort        int  not null default 100,
  company     text not null,                -- who we talked to
  contact     text,                         -- the person on the line
  phone       text,
  website     text,                         -- their https site, if any
  caller      text,                         -- who of us made the call, and as whom
  headline    text,                         -- one-line bottom line
  sections    jsonb not null default '[]',  -- [{ "title": "...", "items": ["...", ...] }, ...]
  links       jsonb not null default '[]',  -- [{ "label": "...", "url": "https://..." }, ...]
  note        text not null default '' check (length(note) <= 4000),
  updated_at  timestamptz,
  updated_by  text
);
alter table lumou_hub.calls enable row level security;

create or replace function public.lumou_hub_calls()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when lumou_hub.member_name() is null then null else coalesce((
    select jsonb_agg(to_jsonb(c) order by c.call_date desc, c.sort, c.id) from lumou_hub.calls c
  ), '[]'::jsonb) end;
$$;

create or replace function public.lumou_hub_call_save(p_id text, p_note text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare who text := lumou_hub.member_name(); r jsonb;
begin
  if who is null then return null; end if;
  update lumou_hub.calls set note = left(coalesce(p_note, note), 4000), updated_at = now(), updated_by = who
   where id = p_id returning to_jsonb(lumou_hub.calls.*) into r;
  return r;
end $$;

revoke all on function public.lumou_hub_calls() from public, anon;
revoke all on function public.lumou_hub_call_save(text, text) from public, anon;
grant execute on function public.lumou_hub_calls() to authenticated;
grant execute on function public.lumou_hub_call_save(text, text) to authenticated;
