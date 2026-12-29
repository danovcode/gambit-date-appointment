-- Date appointment: paste all of this in Supabase > SQL Editor and run it.
-- Safe to run again: it keeps your invites and saved cards.

create table if not exists public.invites (
  id          uuid primary key default gen_random_uuid(),   -- secret, goes in the link
  guest_name  text not null check (char_length(btrim(guest_name)) between 1 and 60),
  created_at  timestamptz not null default now()
);

-- One row per saved card. The gallery shows all of them.
create table if not exists public.picks (
  id           uuid primary key default gen_random_uuid(),
  invite_id    uuid not null references public.invites (id) on delete cascade,
  place_id     text not null check (char_length(place_id) between 1 and 40),
  place_name   text not null check (char_length(btrim(place_name)) between 1 and 40),
  date_on      date not null,
  dress_code   text not null check (char_length(btrim(dress_code)) between 1 and 60),
  please_word  text not null check (char_length(btrim(please_word)) between 1 and 240),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- Upgrade from the first version, where each invite had only one card.
alter table public.picks add column if not exists id uuid not null default gen_random_uuid();
do $$
begin
  if exists (
    select 1 from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
    where c.conrelid = 'public.picks'::regclass and c.contype = 'p' and a.attname = 'invite_id'
  ) then
    alter table public.picks drop constraint picks_pkey;
    alter table public.picks add primary key (id);
  end if;
end $$;

-- The card as it looked on the day it was picked, so changing the main menu never changes the gallery.
alter table public.picks add column if not exists letter text not null default '' check (char_length(letter) <= 2);
alter table public.picks add column if not exists card_image text
  check (char_length(card_image) <= 500000 and card_image ~ '^data:image/(png|jpeg|webp|svg\+xml)[;,]');
create index if not exists picks_invite_idx on public.picks (invite_id);

-- Real photos of the date. The site shrinks them before sending (about 0.3 MB each).
create table if not exists public.photos (
  id          uuid primary key default gen_random_uuid(),
  pick_id     uuid not null references public.picks (id) on delete cascade,
  thumb       text not null check (char_length(thumb) <= 150000 and thumb ~ '^data:image/jpeg;base64,'),
  image       text not null check (char_length(image) <= 2500000 and image ~ '^data:image/jpeg;base64,'),
  created_at  timestamptz not null default now()
);
create index if not exists photos_pick_idx on public.photos (pick_id);

-- The browser never touches the tables, only the functions below, and each needs the invite id.
alter table public.invites enable row level security;
alter table public.picks   enable row level security;
alter table public.photos  enable row level security;
revoke all on public.invites, public.picks, public.photos from anon, authenticated;

drop function if exists public.get_pick(uuid);
drop function if exists public.delete_pick(uuid);
drop function if exists public.save_pick(uuid, text, text, date, text, text);

-- Every card, without pictures. Null for an unknown invite.
create or replace function public.get_cards(p_invite uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('guest_name', i.guest_name, 'cards', coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', p.id, 'place_id', p.place_id, 'place_name', p.place_name, 'letter', p.letter,
      'date_on', p.date_on, 'dress_code', p.dress_code, 'please_word', p.please_word,
      'created_at', p.created_at, 'has_image', p.card_image is not null,
      'photos', (select count(*) from public.photos f where f.pick_id = p.id)
    ) order by p.date_on desc, p.created_at desc)
    from public.picks p where p.invite_id = i.id), '[]'::jsonb))
  from public.invites i where i.id = p_invite;
$$;

-- One card's picture and its small photos.
create or replace function public.get_card_media(p_invite uuid, p_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('card_image', p.card_image, 'photos', coalesce((
    select jsonb_agg(jsonb_build_object('id', f.id, 'thumb', f.thumb) order by f.created_at, f.id)
    from public.photos f where f.pick_id = p.id), '[]'::jsonb))
  from public.picks p where p.id = p_id and p.invite_id = p_invite;
$$;

-- Adds a card, or updates it when the id already exists on this invite.
create or replace function public.save_card(
  p_invite uuid, p_id uuid, p_place_id text, p_place_name text, p_letter text, p_date date, p_dress text, p_word text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.invites where id = p_invite) then
    raise exception 'unknown invite';
  end if;
  insert into public.picks as k (id, invite_id, place_id, place_name, letter, date_on, dress_code, please_word)
  values (p_id, p_invite, p_place_id, btrim(p_place_name), p_letter, p_date, btrim(p_dress), btrim(p_word))
  on conflict (id) do update set
    place_name = excluded.place_name, date_on = excluded.date_on,
    dress_code = excluded.dress_code, please_word = excluded.please_word, updated_at = now()
  where k.invite_id = p_invite;
  if not found then raise exception 'unknown card'; end if;
end;
$$;

-- Keeps the first picture: later calls do nothing.
create or replace function public.set_card_image(p_invite uuid, p_id uuid, p_image text)
returns void language sql security definer set search_path = '' as $$
  update public.picks set card_image = p_image
  where id = p_id and invite_id = p_invite and card_image is null;
$$;

-- A card with photos cannot be removed by accident.
create or replace function public.delete_card(p_invite uuid, p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.photos f join public.picks p on p.id = f.pick_id
             where p.id = p_id and p.invite_id = p_invite) then
    raise exception 'card has photos';
  end if;
  delete from public.picks where id = p_id and invite_id = p_invite;
end;
$$;

create or replace function public.add_photo(p_invite uuid, p_card uuid, p_id uuid, p_thumb text, p_image text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.picks where id = p_card and invite_id = p_invite) then
    raise exception 'unknown card';
  end if;
  if (select count(*) from public.photos where pick_id = p_card) >= 30 then
    raise exception 'card is full';
  end if;
  insert into public.photos (id, pick_id, thumb, image) values (p_id, p_card, p_thumb, p_image)
  on conflict (id) do nothing;
end;
$$;

create or replace function public.get_photo(p_invite uuid, p_id uuid)
returns text language sql stable security definer set search_path = '' as $$
  select f.image from public.photos f join public.picks p on p.id = f.pick_id
  where f.id = p_id and p.invite_id = p_invite;
$$;

create or replace function public.delete_photo(p_invite uuid, p_id uuid)
returns void language sql security definer set search_path = '' as $$
  delete from public.photos f using public.picks p
  where p.id = f.pick_id and f.id = p_id and p.invite_id = p_invite;
$$;

revoke execute on function
  public.get_cards(uuid), public.get_card_media(uuid, uuid),
  public.save_card(uuid, uuid, text, text, text, date, text, text), public.set_card_image(uuid, uuid, text),
  public.delete_card(uuid, uuid), public.add_photo(uuid, uuid, uuid, text, text),
  public.get_photo(uuid, uuid), public.delete_photo(uuid, uuid) from public;
grant execute on function
  public.get_cards(uuid), public.get_card_media(uuid, uuid),
  public.save_card(uuid, uuid, text, text, text, date, text, text), public.set_card_image(uuid, uuid, text),
  public.delete_card(uuid, uuid), public.add_photo(uuid, uuid, uuid, text, text),
  public.get_photo(uuid, uuid), public.delete_photo(uuid, uuid) to anon, authenticated;

notify pgrst, 'reload schema';
