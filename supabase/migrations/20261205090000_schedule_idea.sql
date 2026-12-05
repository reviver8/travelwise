-- Organizers can put an idea straight on the itinerary without running a poll.
-- The existing overlap trigger remains the final authority for clashing times.

alter table public.itinerary_items
  add column source_idea_id uuid references public.ideas(id) on delete set null;

create function public.schedule_idea(
  p_idea_id uuid,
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
  v_idea public.ideas%rowtype;
  v_trip_start date;
  v_trip_end date;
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
    raise exception 'This idea is already on the itinerary.';
  end if;

  if p_day is null or p_day < 1 or p_start is null or p_end is null or p_end <= p_start then
    raise exception 'A valid itinerary day and time range are required';
  end if;

  -- Serialize all schedule mutations in a trip, matching the overlap trigger's lock.
  perform 1 from public.trips t where t.id = v_idea.trip_id for no key update;
  select start_date, end_date into v_trip_start, v_trip_end
  from public.trips where id = v_idea.trip_id;
  if p_day > (v_trip_end - v_trip_start + 1) then
    raise exception 'Day is outside the trip';
  end if;

  insert into public.itinerary_days (trip_id, day, title)
  values (v_idea.trip_id, p_day, 'Day ' || p_day)
  on conflict (trip_id, day) do nothing;

  insert into public.itinerary_items (
    trip_id, day, position, start_time, end_time, status, title, stop_label, category, meta,
    address, price, added_by, source_idea_id
  ) values (
    v_idea.trip_id, p_day,
    coalesce((select max(position) + 1 from public.itinerary_items where trip_id = v_idea.trip_id and day = p_day), 0),
    p_start, p_end, 'confirmed', v_idea.title, v_idea.title, v_idea.category,
    concat_ws(' • ', nullif(v_idea.category, ''), nullif(v_idea.address, ''), nullif(v_idea.price, '')),
    v_idea.address, v_idea.price, v_idea.added_by, v_idea.id
  );

  update public.ideas set status = 'confirmed' where id = v_idea.id;
end;
$$;

create or replace function public.remove_itinerary_stop(p_item_id uuid)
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

  -- Only source-poll or source-idea linkage identifies the idea; never guess from a legacy stop's title.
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
  if v_item.source_idea_id is not null then
    perform 1 from public.ideas i where i.id = v_item.source_idea_id and i.trip_id = v_item.trip_id for update;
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

  if v_item.source_idea_id is not null then
    update public.ideas i set status = 'open'
    where i.id = v_item.source_idea_id and i.trip_id = v_item.trip_id and i.status = 'confirmed'
      and not exists (
        select 1 from public.itinerary_items other
        where other.trip_id = v_item.trip_id and other.status = 'confirmed'
          and other.source_idea_id = v_item.source_idea_id
      );
  end if;
end;
$$;

revoke execute on function public.schedule_idea(uuid, integer, time, time) from public, anon;
grant execute on function public.schedule_idea(uuid, integer, time, time) to authenticated;
revoke execute on function public.remove_itinerary_stop(uuid) from public, anon;
grant execute on function public.remove_itinerary_stop(uuid) to authenticated;
