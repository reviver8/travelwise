-- Organizer RPCs for editing and removing confirmed itinerary stops.
-- The existing overlap trigger remains the final authority for confirmed schedule writes.

create function public.reschedule_itinerary_stop(
  p_item_id uuid,
  p_day integer,
  p_start time,
  p_end time
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.itinerary_items%rowtype;
  v_trip_start date;
  v_trip_end date;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if p_day is null or p_day < 1 or p_start is null or p_end is null or p_end <= p_start then
    raise exception 'A valid itinerary day and time range are required';
  end if;

  select * into v_item
  from public.itinerary_items
  where id = p_item_id
  for update;
  if not found then raise exception 'Itinerary stop not found'; end if;
  if not public.is_trip_organizer(v_item.trip_id) then
    raise exception 'Organizer access required';
  end if;
  if v_item.status <> 'confirmed' then
    raise exception 'Only confirmed itinerary stops can be rescheduled';
  end if;

  -- Serialize all schedule mutations in a trip, matching the overlap trigger's lock.
  perform 1 from public.trips t where t.id = v_item.trip_id for no key update;
  select start_date, end_date into v_trip_start, v_trip_end
  from public.trips where id = v_item.trip_id;
  if p_day > (v_trip_end - v_trip_start + 1) then
    raise exception 'Day is outside the trip';
  end if;

  insert into public.itinerary_days (trip_id, day, title)
  values (v_item.trip_id, p_day, 'Day ' || p_day)
  on conflict (trip_id, day) do nothing;

  update public.itinerary_items
  set day = p_day,
      start_time = p_start,
      end_time = p_end,
      position = case when p_day = v_item.day then v_item.position else (
        select coalesce(max(i.position) + 1, 0)
        from public.itinerary_items i
        where i.trip_id = v_item.trip_id and i.day = p_day
      ) end
  where id = p_item_id;
end;
$$;

create function public.remove_itinerary_stop(p_item_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.itinerary_items%rowtype;
  v_idea_id uuid;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  select * into v_item
  from public.itinerary_items
  where id = p_item_id
  for update;
  if not found then raise exception 'Itinerary stop not found'; end if;
  if not public.is_trip_organizer(v_item.trip_id) then
    raise exception 'Organizer access required';
  end if;
  if v_item.status <> 'confirmed' then
    raise exception 'Only confirmed itinerary stops can be removed';
  end if;

  -- Only source-poll linkage identifies the idea; never guess from a legacy stop's title.
  if v_item.source_poll_id is not null then
    select o.idea_id into v_idea_id
    from public.polls p
    join public.poll_options o on o.id = p.winning_option_id and o.poll_id = p.id
    where p.id = v_item.source_poll_id and p.trip_id = v_item.trip_id;
  end if;

  -- Follow the same idea-before-trip lock order used by poll resolution.
  if v_idea_id is not null then
    perform 1 from public.ideas i where i.id = v_idea_id and i.trip_id = v_item.trip_id for update;
  end if;
  perform 1 from public.trips t where t.id = v_item.trip_id for no key update;

  delete from public.itinerary_items where id = p_item_id;

  if v_idea_id is not null then
    update public.ideas i set status = 'open'
    where i.id = v_idea_id and i.trip_id = v_item.trip_id and i.status = 'confirmed'
      and not exists (
        select 1 from public.itinerary_items other
        join public.polls other_poll on other_poll.id = other.source_poll_id
        join public.poll_options other_option
          on other_option.id = other_poll.winning_option_id and other_option.poll_id = other_poll.id
        where other.trip_id = v_item.trip_id and other.status = 'confirmed'
          and other_option.idea_id = v_idea_id
      );
  end if;
end;
$$;

revoke execute on function public.reschedule_itinerary_stop(uuid, integer, time, time) from public, anon;
grant execute on function public.reschedule_itinerary_stop(uuid, integer, time, time) to authenticated;
revoke execute on function public.remove_itinerary_stop(uuid) from public, anon;
grant execute on function public.remove_itinerary_stop(uuid) to authenticated;

-- The sample-trip factory uses the existing INSERT policy. Route user edits and removals
-- through these RPCs so they enforce schedule validation and retain poll history.
revoke update, delete on public.itinerary_items from public, anon, authenticated;
