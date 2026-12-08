begin;

create table public.street_spots (
  id uuid primary key,
  user_id uuid not null references auth.users on delete cascade,
  spot_day date not null,
  created_at timestamptz not null default statement_timestamp(),
  car text not null check (char_length(btrim(car)) between 1 and 80),
  location text not null check (char_length(btrim(location)) between 1 and 80),
  caption text not null check (char_length(caption) <= 280),
  handle text not null check (handle ~ '^[a-z0-9_.]{3,24}$'),
  image_path text not null unique,
  unique (user_id, spot_day)
);
create index street_spots_recent on public.street_spots (created_at desc, id desc);

create table public.street_reactions (
  user_id uuid not null references auth.users on delete cascade,
  spot_id uuid not null references public.street_spots on delete cascade,
  reaction text not null check (reaction in ('liked', 'saved')),
  primary key (user_id, spot_id, reaction)
);
create index street_reactions_by_spot on public.street_reactions (spot_id, reaction);

alter table public.street_spots enable row level security;
alter table public.street_reactions enable row level security;
revoke all on public.street_spots, public.street_reactions from public, anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('street-spots', 'street-spots', true, 3000000, array['image/jpeg']);

create function public.can_remove_street_photo(photo_path text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select auth.uid() is not null
    and split_part(photo_path, '/', 1) = auth.uid()::text
    and not exists (select from public.street_spots s where s.image_path = photo_path);
$$;

create policy street_photo_upload on storage.objects for insert to authenticated
with check (
  bucket_id = 'street-spots'
  and split_part(name, '/', 1) = auth.uid()::text
  and split_part(name, '/', 2) ~ '^[0-9a-f-]{36}\.jpg$'
  and array_length(string_to_array(name, '/'), 1) = 2
);

create policy street_photo_owner_lookup on storage.objects for select to authenticated
using (bucket_id = 'street-spots' and split_part(name, '/', 1) = auth.uid()::text);

create policy street_photo_cleanup on storage.objects for delete to authenticated
using (bucket_id = 'street-spots' and public.can_remove_street_photo(name));

create function public.used_spot_today()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select from public.street_spots s
    where s.user_id = auth.uid()
      and s.spot_day = (statement_timestamp() at time zone 'America/Los_Angeles')::date
  );
$$;

create function public.record_spot(spot_id uuid, car_name text, spot_location text, spot_caption text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  account_id uuid := auth.uid();
  account_handle text;
  photo_path text := account_id::text || '/' || spot_id::text || '.jpg';
begin
  if account_id is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  if not exists (
    select from storage.objects o where o.bucket_id = 'street-spots'
      and o.name = photo_path and o.owner_id = account_id::text
  ) then
    raise exception 'Upload a photo first' using errcode = '22023';
  end if;
  select lower(u.raw_user_meta_data->>'handle') into account_handle
  from auth.users u where u.id = account_id;
  if account_handle is null or account_handle !~ '^[a-z0-9_.]{3,24}$' then
    account_handle := 'spotter.' || left(account_id::text, 8);
  end if;
  insert into public.street_spots (id, user_id, spot_day, car, location, caption, handle, image_path)
  values (
    spot_id, account_id, (statement_timestamp() at time zone 'America/Los_Angeles')::date,
    btrim(car_name), btrim(spot_location), btrim(coalesce(spot_caption, '')), account_handle, photo_path
  );
end;
$$;

create function public.set_spot_reaction(spot_id uuid, reaction text, enabled boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  if reaction is null or reaction not in ('liked', 'saved') or enabled is null then
    raise exception 'Invalid reaction' using errcode = '22023';
  end if;
  if enabled then
    insert into public.street_reactions values (auth.uid(), spot_id, reaction)
    on conflict do nothing;
  else
    delete from public.street_reactions r where r.user_id = auth.uid()
      and r.spot_id = set_spot_reaction.spot_id and r.reaction = set_spot_reaction.reaction;
  end if;
end;
$$;

create function public.read_tape(tape_view text, tape_order text, tape_offset integer)
returns table (
  id uuid, created_at timestamptz, car text, location text, caption text, handle text,
  image_path text, likes bigint, liked boolean, saved boolean, mine boolean
)
language sql stable security definer set search_path = ''
as $$
  select s.id, s.created_at, s.car, s.location, s.caption, s.handle, s.image_path,
    reactions.likes, coalesce(reactions.liked, false), coalesce(reactions.saved, false),
    coalesce(s.user_id = auth.uid(), false)
  from public.street_spots s
  cross join lateral (
    select count(*) filter (where r.reaction = 'liked') as likes,
      bool_or(r.reaction = 'liked' and r.user_id = auth.uid()) as liked,
      bool_or(r.reaction = 'saved' and r.user_id = auth.uid()) as saved
    from public.street_reactions r where r.spot_id = s.id
  ) reactions
  where tape_view = 'feed' or (tape_view = 'mine' and s.user_id = auth.uid())
    or (tape_view = 'saved' and reactions.saved)
  order by case when tape_order = 'liked' then reactions.likes end desc, s.created_at desc, s.id desc
  limit 19 offset greatest(tape_offset, 0);
$$;

revoke execute on function public.can_remove_street_photo(text), public.used_spot_today(),
  public.record_spot(uuid, text, text, text), public.set_spot_reaction(uuid, text, boolean),
  public.read_tape(text, text, int) from public, anon, authenticated;
grant execute on function public.can_remove_street_photo(text), public.used_spot_today(),
  public.record_spot(uuid, text, text, text), public.set_spot_reaction(uuid, text, boolean)
  to authenticated;
grant execute on function public.read_tape(text, text, int) to anon, authenticated;

commit;
