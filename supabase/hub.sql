-- LumOU Hub: the private landing page for Uriya and Ori (lumoriuriya.github.io/LumouHub).
-- The list of sites lives ONLY here, never in the page source. It is readable only through
-- public.lumou_hub() and only by a signed-in Google account listed in lumou_hub.members.
-- The lumou_hub schema is NOT exposed to the API; anon has no access at all.
-- Run once in the Supabase SQL editor (LumOU DB). Safe to re-run.

create schema if not exists lumou_hub;
revoke all on schema lumou_hub from public, anon, authenticated;

create table if not exists lumou_hub.members (
  email  text primary key check (email = lower(email) and email like '%@gmail.com'),
  name   text not null
);

create table if not exists lumou_hub.sites (
  id         text primary key,
  sort       int  not null default 100,
  grp        text not null,              -- group chip: תכשיטים / קונדיטוריה / חנויות / כלים
  title      text not null,
  subtitle   text,
  url        text not null,
  admin_url  text,
  image      text,
  image_fit  text not null default 'cover' check (image_fit in ('cover','contain')),
  status     text not null default 'POC',
  active     boolean not null default true
);

alter table lumou_hub.members enable row level security;   -- no policies: unreachable via the API
alter table lumou_hub.sites   enable row level security;

-- Members. Add Ori's and Uriya's personal Gmail here (lowercase).
insert into lumou_hub.members (email, name) values
  ('lumoriuriya@gmail.com', 'LumOU')
on conflict (email) do nothing;

-- Sites. The jewelry POCs are two sites (luxury, simple); each one holds every shop (?shop=<id>).
insert into lumou_hub.sites (id, sort, grp, title, subtitle, url, admin_url, image, image_fit, status) values
  ('jewels-lux',   10, 'תכשיטים', 'אתר דמה יוקרתי', 'עיצוב אדיטוריאל עם וידאו אינטראקטיבי · כל החנויות',
     'https://lumoriuriya.github.io/JewelsPrestigiousPOC/',
     'https://lumoriuriya.github.io/JewelsPrestigiousPOC/admin.html',
     'https://lumoriuriya.github.io/JewelsPrestigiousPOC/img/hero-couple.jpg', 'cover', 'POC'),
  ('jewels-simple', 20, 'תכשיטים', 'אתר דמה פשוט', 'דף אחד עם תמונה בפתיחה · כל החנויות',
     'https://lumoriuriya.github.io/JewelsSimplePOC/',
     'https://lumoriuriya.github.io/JewelsSimplePOC/admin.html',
     'https://lumoriuriya.github.io/JewelsSimplePOC/img/neck2.jpg', 'cover', 'POC'),
  ('miel',         50, 'קונדיטוריה', 'אתר דמה MIEL פטיסרי',    'עוגה שנבנית בגלילה',
     'https://lumoriuriya.github.io/PatisseriePOC/', null,
     'https://lumoriuriya.github.io/PatisseriePOC/img/still-entremet.jpg', 'cover', 'POC'),
  ('bakery-telyzhak', 55, 'קונדיטוריה', 'אתר דמה מאפיית תל יצחק', 'סרט גלילה של הסופגניות · ההזמנות באתר שלהם',
     'https://lumoriuriya.github.io/BakeryTeIyzhak/', null,
     'https://lumoriuriya.github.io/BakeryTeIyzhak/img/story/pistachio.jpg', 'cover', 'POC'),
  ('kolbohome',    60, 'חנויות', 'KolboHome',            'חנות אונליין · Next.js',
     'https://lumoriuriya.github.io/KolboHomePOC/',
     'https://lumoriuriya.github.io/KolboHomePOC/admin.html',
     'https://lumoriuriya.github.io/KolboHomePOC/brand/kolbohome-logo.png', 'contain', 'לקוח')
on conflict (id) do update set
  sort = excluded.sort, grp = excluded.grp, title = excluded.title, subtitle = excluded.subtitle,
  url = excluded.url, admin_url = excluded.admin_url, image = excluded.image,
  image_fit = excluded.image_fit, status = excluded.status;

-- Tasks (the "משימות" tab). Rows live only here, never in the page source (the repo is public):
-- seed them from a local file, not from this one. Members tick tasks/stops and write notes through
-- the two functions below; the tables themselves are unreachable through the API.
create table if not exists lumou_hub.tasks (
  id          text primary key,
  day         date not null,
  sort        int  not null default 100,
  title       text not null,
  detail      text,
  link        text,                         -- optional https link (e.g. a Google Maps route)
  link_label  text,
  done        boolean not null default false,
  note        text not null default '' check (length(note) <= 4000),
  updated_at  timestamptz,
  updated_by  text
);
create table if not exists lumou_hub.task_stops (
  id          text primary key,
  task_id     text not null references lumou_hub.tasks(id) on delete cascade,
  sort        int  not null default 100,
  name        text not null,
  address     text,
  rating      numeric(2,1),
  reviews     int,
  phone       text,
  tag         text,                         -- short label: "בדרך", "הצעת שדרוג", ...
  info        text,                         -- fixed remark from research
  visited     boolean not null default false,
  note        text not null default '' check (length(note) <= 4000),
  updated_at  timestamptz,
  updated_by  text
);
alter table lumou_hub.tasks      enable row level security;
alter table lumou_hub.task_stops enable row level security;

-- Who is calling: the member's name for a verified Google account on the list, otherwise null.
create or replace function lumou_hub.member_name()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select m.name from lumou_hub.members m
  where m.email = lower(auth.jwt() ->> 'email')
    and exists (select 1 from auth.identities i where i.user_id = auth.uid() and i.provider = 'google');
$$;
revoke all on function lumou_hub.member_name() from public, anon, authenticated;

-- The only door in: returns the sites only for a verified Google account on the members list.
create or replace function public.lumou_hub()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  claims jsonb := auth.jwt();
  mail   text  := lower(claims ->> 'email');
  who    text;
begin
  -- The user must have a Google identity with this same (confirmed) email, checked in auth.* itself
  -- rather than in JWT metadata, which varies between accounts.
  if mail is null then
    return jsonb_build_object('member', false, 'reason', 'no_email');
  end if;
  if not exists (select 1 from auth.identities i where i.user_id = auth.uid() and i.provider = 'google') then
    return jsonb_build_object('member', false, 'reason', 'no_google');
  end if;

  select m.name into who from lumou_hub.members m where m.email = mail;
  if who is null then
    return jsonb_build_object('member', false, 'reason', 'not_member');
  end if;

  return jsonb_build_object(
    'member', true,
    'name', who,
    'sites', coalesce((
      select jsonb_agg(to_jsonb(s) - 'active' order by s.sort)
      from lumou_hub.sites s where s.active
    ), '[]'::jsonb),
    'tasks', coalesce((
      select jsonb_agg(to_jsonb(t) || jsonb_build_object('stops', coalesce((
          select jsonb_agg(to_jsonb(x) - 'task_id' order by x.sort, x.id)
          from lumou_hub.task_stops x where x.task_id = t.id), '[]'::jsonb))
        order by t.day, t.sort, t.id)
      from lumou_hub.tasks t
    ), '[]'::jsonb)
  );
end $$;

revoke all on function public.lumou_hub() from public, anon;
grant execute on function public.lumou_hub() to authenticated;

-- Tick a task done / write its note. Returns the saved row, or null when the caller is not a member.
create or replace function public.lumou_hub_task_save(p_id text, p_done boolean, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare who text := lumou_hub.member_name(); r jsonb;
begin
  if who is null then return null; end if;
  update lumou_hub.tasks set done = coalesce(p_done, done), note = left(coalesce(p_note, note), 4000),
         updated_at = now(), updated_by = who
   where id = p_id returning to_jsonb(lumou_hub.tasks.*) into r;
  return r;
end $$;

-- Mark a stop visited / write its note.
create or replace function public.lumou_hub_stop_save(p_id text, p_visited boolean, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare who text := lumou_hub.member_name(); r jsonb;
begin
  if who is null then return null; end if;
  update lumou_hub.task_stops set visited = coalesce(p_visited, visited), note = left(coalesce(p_note, note), 4000),
         updated_at = now(), updated_by = who
   where id = p_id returning to_jsonb(lumou_hub.task_stops.*) into r;
  return r;
end $$;

revoke all on function public.lumou_hub_task_save(text, boolean, text) from public, anon;
revoke all on function public.lumou_hub_stop_save(text, boolean, text) from public, anon;
grant execute on function public.lumou_hub_task_save(text, boolean, text) to authenticated;
grant execute on function public.lumou_hub_stop_save(text, boolean, text) to authenticated;

notify pgrst, 'reload schema';
