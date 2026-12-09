begin;

alter table public.street_spots
  add column additional_image_paths text[] not null default '{}'
    check (cardinality(additional_image_paths) <= 3);

alter policy street_photo_upload on storage.objects
with check (
  bucket_id = 'street-spots'
  and split_part(name, '/', 1) = auth.uid()::text
  and split_part(name, '/', 2) ~ '^[0-9a-f-]{36}(-[2-4])?\.jpg$'
  and array_length(string_to_array(name, '/'), 1) = 2
);

create or replace function public.can_remove_street_photo(photo_path text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select auth.uid() is not null
    and split_part(photo_path, '/', 1) = auth.uid()::text
    and not exists (
      select from public.street_spots s
      where s.image_path = photo_path or photo_path = any(s.additional_image_paths)
    );
$$;

create function public.record_spot_carousel(
  spot_id uuid, car_name text, spot_location text, spot_caption text, photo_count integer
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  account_id uuid := auth.uid();
  photo_prefix text := account_id::text || '/' || spot_id::text;
  extras text[];
begin
  if account_id is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  if photo_count is null or photo_count not between 1 and 4 then
    raise exception 'Add 1 to 4 photos' using errcode = '22023';
  end if;

  select array(select photo_prefix || '-' || n::text || '.jpg'
    from generate_series(2, photo_count) as n order by n)
  into extras;

  if exists (
    select from unnest(extras) as photo_path
    where not exists (
      select from storage.objects o where o.bucket_id = 'street-spots'
        and o.name = photo_path and o.owner_id = account_id::text
    )
  ) then
    raise exception 'Upload all photos first' using errcode = '22023';
  end if;

  perform public.record_spot(spot_id, car_name, spot_location, spot_caption);
  update public.street_spots set additional_image_paths = extras where id = spot_id;
end;
$$;

create function public.read_tape_carousel(tape_view text, tape_order text, tape_offset integer)
returns table (
  id uuid, created_at timestamptz, car text, location text, caption text, handle text,
  image_paths text[], likes bigint, liked boolean, saved boolean, mine boolean
)
language sql stable security definer set search_path = ''
as $$
  select r.id, r.created_at, r.car, r.location, r.caption, r.handle,
    array_prepend(r.image_path, s.additional_image_paths), r.likes, r.liked, r.saved, r.mine
  from public.read_tape(tape_view, tape_order, tape_offset) with ordinality r
  join public.street_spots s on s.id = r.id
  order by r.ordinality;
$$;

revoke execute on function public.record_spot_carousel(uuid, text, text, text, integer),
  public.read_tape_carousel(text, text, integer) from public, anon, authenticated;
grant execute on function public.record_spot_carousel(uuid, text, text, text, integer) to authenticated;
grant execute on function public.read_tape_carousel(text, text, integer) to anon, authenticated;

commit;
