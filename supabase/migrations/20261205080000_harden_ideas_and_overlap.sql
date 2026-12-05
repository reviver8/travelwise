-- Ideas are removed only through remove_idea (organizer-only, refuses open polls and scheduled ideas).
revoke delete on public.ideas from public, anon, authenticated;

-- The overlap check ran before row security, so any signed-in user who knew a trip id could learn stop
-- titles from its error text. Reject callers who are not the trip's organizer before looking at the schedule.
-- Server-side seeding runs without a signed-in user and is left alone.
create or replace function public.guard_confirmed_itinerary_overlap()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_conflict_title text;
  v_excluded_item_id uuid;
begin
  if auth.uid() is not null and not public.is_trip_organizer(new.trip_id) then
    raise exception 'new row violates row-level security policy for table "itinerary_items"'
      using errcode = '42501';
  end if;

  if new.status <> 'confirmed' then return new; end if;
  if new.end_time <= new.start_time then
    raise exception 'End time must be after start time';
  end if;

  -- The trip row is a stable serialization point for all schedules within this trip.
  perform 1
  from public.trips t
  where t.id = new.trip_id
  for no key update;

  if tg_op = 'UPDATE' then
    v_excluded_item_id := old.id;
  end if;

  select existing.title into v_conflict_title
  from public.itinerary_items existing
  where existing.trip_id = new.trip_id
    and existing.day = new.day
    and existing.status = 'confirmed'
    and existing.start_time < new.end_time
    and new.start_time < existing.end_time
    and (v_excluded_item_id is null or existing.id <> v_excluded_item_id)
  order by existing.start_time, existing.position, existing.id
  limit 1;

  if v_conflict_title is not null then
    raise exception 'Schedule overlaps with "%"', v_conflict_title;
  end if;
  return new;
end;
$$;
