-- Lets an invite landing page show a trip's details before the user joins.
-- Returns one row for the trip matching the code, or raises if none matches.
create or replace function public.preview_invite(p_invite_code text)
returns table (
  trip_name text,
  start_date date,
  end_date date,
  member_count integer,
  is_member boolean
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
    t.start_date,
    t.end_date,
    (select count(*)::integer from public.trip_members m where m.trip_id = t.id),
    exists (
      select 1 from public.trip_members m
      where m.trip_id = t.id and m.user_id = auth.uid()
    )
  from public.trips t
  where t.id = v_trip_id;
end;
$$;

revoke execute on function public.preview_invite(text) from public;
grant execute on function public.preview_invite(text) to anon, authenticated;
