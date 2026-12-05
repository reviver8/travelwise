-- Organizers can remove an idea. Ideas in an open poll or already on the itinerary are kept.
create function public.remove_idea(p_idea_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_idea public.ideas%rowtype;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  select * into v_idea from public.ideas where id = p_idea_id for update;
  if not found then raise exception 'Idea not found'; end if;
  if not public.is_trip_organizer(v_idea.trip_id) then
    raise exception 'Organizer access required';
  end if;

  if exists (
    select 1
    from public.poll_options o
    join public.polls p on p.id = o.poll_id
    where o.idea_id = v_idea.id
      and p.resolved_at is null
      and p.cancelled_at is null
  ) then
    raise exception 'This idea is in an open poll. Close or cancel that poll first.';
  end if;

  if v_idea.status = 'confirmed' then
    raise exception 'This idea is already on the itinerary. Remove its stop first.';
  end if;

  delete from public.ideas where id = v_idea.id;
end;
$$;

revoke execute on function public.remove_idea(uuid) from public, anon;
grant execute on function public.remove_idea(uuid) to authenticated;
