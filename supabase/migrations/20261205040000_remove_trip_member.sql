-- Let an organizer remove a member from a trip. Only the membership row is deleted. The person's
-- ideas, polls, and votes stay on the trip. Organizers cannot remove themselves or other organizers.
create function public.remove_trip_member(p_trip_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if not public.is_trip_organizer(p_trip_id) then
    raise exception 'Organizer access required';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'The organizer cannot remove themselves from the trip.';
  end if;

  select tm.role into v_role
  from public.trip_members tm
  where tm.trip_id = p_trip_id and tm.user_id = p_user_id;
  if not found then
    raise exception 'That person is not a member of this trip.';
  end if;
  if v_role = 'organizer' then
    raise exception 'Organizers cannot be removed.';
  end if;

  delete from public.trip_members
  where trip_id = p_trip_id and user_id = p_user_id;
end;
$$;

revoke execute on function public.remove_trip_member(uuid, uuid) from public, anon;
grant execute on function public.remove_trip_member(uuid, uuid) to authenticated;
