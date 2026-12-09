begin;

create table public.street_demo_spots (
  id text primary key
);
insert into public.street_demo_spots values
  ('demo-fuel'), ('demo-m3'), ('demo-promenade'), ('demo-supra'), ('demo-rx7'), ('demo-rally');

create table public.street_comments (
  id uuid primary key default gen_random_uuid(),
  spot_ref text not null,
  user_id uuid not null references auth.users on delete cascade,
  handle text not null,
  body text not null check (char_length(body) between 1 and 280),
  created_at timestamptz not null default statement_timestamp()
);
create index street_comments_by_spot on public.street_comments (spot_ref, created_at desc, id desc);
create index street_comments_by_author on public.street_comments (user_id, created_at desc);

create table public.street_demo_likes (
  spot_ref text not null references public.street_demo_spots(id),
  user_id uuid not null references auth.users on delete cascade,
  primary key (spot_ref, user_id)
);
alter table public.street_demo_spots enable row level security;
alter table public.street_comments enable row level security;
alter table public.street_demo_likes enable row level security;
revoke all on public.street_comments, public.street_demo_likes, public.street_demo_spots from public, anon, authenticated;

create function public.read_tape_spot(spot_id uuid)
returns table (
  id uuid, created_at timestamptz, car text, location text, handle text,
  image_paths text[], likes bigint, liked boolean, saved boolean, mine boolean
)
language sql stable security definer set search_path = ''
as $$
  select s.id, s.created_at, s.car, s.location, s.handle,
    array_prepend(s.image_path, s.additional_image_paths),
    count(*) filter (where r.reaction = 'liked'),
    coalesce(bool_or(r.reaction = 'liked' and r.user_id = auth.uid()), false),
    coalesce(bool_or(r.reaction = 'saved' and r.user_id = auth.uid()), false),
    coalesce(s.user_id = auth.uid(), false)
  from public.street_spots s
  left join public.street_reactions r on r.spot_id = s.id
  where s.id = $1
  group by s.id;
$$;

create function public.read_tape_comments(spot_key text, comment_offset integer)
returns table (id uuid, handle text, body text, created_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select c.id, c.handle, c.body, c.created_at
  from public.street_comments c
  where c.spot_ref = spot_key
  order by c.created_at desc, c.id desc
  limit 31 offset greatest(comment_offset, 0);
$$;

create function public.add_tape_comment(spot_key text, comment_body text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  account uuid := auth.uid();
  author_handle text;
begin
  if account is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  if not exists (select from public.street_demo_spots d where d.id = spot_key) then
    if spot_key is null or spot_key !~ '^[0-9a-fA-F-]{36}$' then
      raise exception 'Spot unavailable' using errcode = '22023';
    end if;
    if not exists (select from public.street_spots s where s.id = spot_key::uuid) then
      raise exception 'Spot unavailable' using errcode = '22023';
    end if;
    spot_key := (spot_key::uuid)::text;
  end if;
  perform pg_advisory_xact_lock(hashtext(account::text), 16831);
  if (select count(*) from public.street_comments c where c.user_id = account
         and c.created_at > statement_timestamp() - interval '1 minute') >= 6 then
    raise exception 'Please slow down' using errcode = 'P0001';
  end if;
  select lower(u.raw_user_meta_data->>'handle') into author_handle from auth.users u where u.id = account;
  if author_handle is null or author_handle !~ '^[a-z0-9_.]{3,24}$' then
    author_handle := 'spotter.' || left(account::text, 8);
  end if;
  insert into public.street_comments (spot_ref, user_id, handle, body)
  values (spot_key, account, author_handle, btrim(comment_body));
end;
$$;

create function public.read_tape_demo_likes()
returns table (spot_ref text, likes bigint, liked boolean)
language sql stable security definer set search_path = ''
as $$
  select d.id, count(l.user_id), coalesce(bool_or(l.user_id = auth.uid()), false)
  from public.street_demo_spots d
  left join public.street_demo_likes l on l.spot_ref = d.id
  group by d.id;
$$;

create function public.set_tape_demo_like(spot_key text, enabled boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  if enabled then
    insert into public.street_demo_likes values (spot_key, auth.uid()) on conflict do nothing;
  else
    delete from public.street_demo_likes l where l.user_id = auth.uid() and l.spot_ref = spot_key;
  end if;
end;
$$;

revoke execute on function public.read_tape_spot(uuid), public.read_tape_comments(text, integer),
  public.add_tape_comment(text, text), public.read_tape_demo_likes(), public.set_tape_demo_like(text, boolean)
  from public, anon, authenticated;
grant execute on function public.read_tape_spot(uuid), public.read_tape_comments(text, integer),
  public.read_tape_demo_likes() to anon, authenticated;
grant execute on function public.add_tape_comment(text, text), public.set_tape_demo_like(text, boolean) to authenticated;

commit;
