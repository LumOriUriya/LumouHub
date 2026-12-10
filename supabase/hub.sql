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

-- Sites.
insert into lumou_hub.sites (id, sort, grp, title, subtitle, url, admin_url, image, image_fit, status) values
  ('smadar-lux',   10, 'תכשיטים', 'סמדר · יוקרתי',       'רעננה · עיצוב אדיטוריאל עם וידאו אינטראקטיבי',
     'https://lumoriuriya.github.io/JewelsPrestigiousPOC/?shop=smadar',
     'https://lumoriuriya.github.io/JewelsPrestigiousPOC/admin.html',
     'https://lumoriuriya.github.io/JewelsPrestigiousPOC/img/dark2.jpg', 'cover', 'POC'),
  ('zahav-lux',    20, 'תכשיטים', 'חנות זהב · יוקרתי',   'כפר סבא · עיצוב אדיטוריאל',
     'https://lumoriuriya.github.io/JewelsPrestigiousPOC/?shop=hanut-zahav',
     'https://lumoriuriya.github.io/JewelsPrestigiousPOC/admin.html',
     'https://lumoriuriya.github.io/JewelsPrestigiousPOC/img/zahav-hero.jpg', 'cover', 'POC'),
  ('zahav-simple', 30, 'תכשיטים', 'חנות זהב · פשוט',     'כפר סבא · דף אחד, שחור וזהב',
     'https://lumoriuriya.github.io/JewelsSimplePOC/?shop=hanut-zahav',
     'https://lumoriuriya.github.io/JewelsSimplePOC/admin.html',
     'https://lumoriuriya.github.io/JewelsSimplePOC/img/neck2.jpg', 'cover', 'POC'),
  ('smadar-simple',40, 'תכשיטים', 'סמדר · פשוט',         'רעננה · דף אחד, ירוק אמרלד',
     'https://lumoriuriya.github.io/JewelsSimplePOC/?shop=smadar',
     'https://lumoriuriya.github.io/JewelsSimplePOC/admin.html',
     'https://lumoriuriya.github.io/JewelsSimplePOC/img/ring3.jpg', 'cover', 'POC'),
  ('miel',         50, 'קונדיטוריה', 'MIEL · פטיסרי',    'עוגה שנבנית בגלילה',
     'https://lumoriuriya.github.io/PatisseriePOC/', null,
     'https://lumoriuriya.github.io/PatisseriePOC/img/still-entremet.jpg', 'cover', 'POC'),
  ('kolbohome',    60, 'חנויות', 'KolboHome',            'חנות אונליין · Next.js',
     'https://lumoriuriya.github.io/KolboHomePOC/',
     'https://lumoriuriya.github.io/KolboHomePOC/admin.html',
     'https://lumoriuriya.github.io/KolboHomePOC/brand/kolbohome-logo.png', 'contain', 'לקוח'),
  ('jewels-hub',   70, 'כלים', 'JewelsPOC · מרכז קישורים', 'כל ארבעת השילובים, וקישורים ישנים',
     'https://lumoriuriya.github.io/JewelsPOC/', null, null, 'cover', 'כלי')
on conflict (id) do update set
  sort = excluded.sort, grp = excluded.grp, title = excluded.title, subtitle = excluded.subtitle,
  url = excluded.url, admin_url = excluded.admin_url, image = excluded.image,
  image_fit = excluded.image_fit, status = excluded.status;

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
  if mail is null or not exists (
       select 1 from auth.users u
       join auth.identities i on i.user_id = u.id and i.provider = 'google'
       where u.id = auth.uid() and lower(u.email) = mail and u.email_confirmed_at is not null
         and lower(i.identity_data ->> 'email') = mail) then
    return jsonb_build_object('member', false);
  end if;

  select m.name into who from lumou_hub.members m where m.email = mail;
  if who is null then
    return jsonb_build_object('member', false);
  end if;

  return jsonb_build_object(
    'member', true,
    'name', who,
    'sites', coalesce((
      select jsonb_agg(to_jsonb(s) - 'active' order by s.sort)
      from lumou_hub.sites s where s.active
    ), '[]'::jsonb)
  );
end $$;

revoke all on function public.lumou_hub() from public, anon;
grant execute on function public.lumou_hub() to authenticated;

notify pgrst, 'reload schema';
