-- Invite landing page also shows where the trip is going and who organizes it.
-- The return table changes, so the old function has to be dropped first.
-- Exposes only the organizer's display name, never an email or an id.
drop function if exists public.preview_invite(text);

create function public.preview_invite(p_invite_code text)
returns table (
  trip_name text,
  destination text,
  start_date date,
  end_date date,
  member_count integer,
  is_member boolean,
  organizer_name text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trip_id uuid;
begin
  select t.id into v_trip_id from public.trips t
  where t.invite_code = upper(trim(p_invite_code));
  if v_trip_id is null then raise exception 'No trip matches this invite code'; end if;

  return query
  select
    t.name,
    t.destination,
    t.start_date,
    t.end_date,
    (select count(*)::integer from public.trip_members m where m.trip_id = t.id),
    exists (
      select 1 from public.trip_members m
      where m.trip_id = t.id and m.user_id = auth.uid()
    ),
    (
      select p.name from public.trip_members m
      join public.profiles p on p.id = m.user_id
      where m.trip_id = t.id and m.role = 'organizer'
      order by m.joined_at nulls last, p.name
      limit 1
    )
  from public.trips t
  where t.id = v_trip_id;
end;
$$;

revoke execute on function public.preview_invite(text) from public;
grant execute on function public.preview_invite(text) to anon, authenticated;
