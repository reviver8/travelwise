-- A poll can carry the day and time slot the group is choosing between. Closing the poll reuses it.
alter table public.polls
  add column planned_day integer,
  add column planned_start time,
  add column planned_end time;

alter table public.polls
  add constraint polls_planned_slot_check check (
    (planned_day is null and planned_start is null and planned_end is null)
    or (planned_day >= 1 and planned_start is not null and planned_end is not null and planned_end > planned_start)
  );

-- Creates the poll the same way create_poll does, then stores the planned slot on it.
create function public.create_poll_slot(
  p_trip_id uuid,
  p_question text,
  p_idea_ids uuid[],
  p_day integer,
  p_start time,
  p_end time
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_poll_id uuid;
  v_trip_start date;
  v_trip_end date;
begin
  if p_day is null or p_start is null or p_end is null or p_end <= p_start then
    raise exception 'A valid day and time slot are required';
  end if;
  select start_date, end_date into v_trip_start, v_trip_end from public.trips where id = p_trip_id;
  if v_trip_start is null then raise exception 'Trip not found'; end if;
  if p_day > (v_trip_end - v_trip_start + 1) then raise exception 'Day is outside the trip'; end if;

  v_poll_id := public.create_poll(p_trip_id, p_question, p_idea_ids);

  update public.polls
  set planned_day = p_day, planned_start = p_start, planned_end = p_end
  where id = v_poll_id;

  return v_poll_id;
end;
$$;

revoke execute on function public.create_poll_slot(uuid, text, uuid[], integer, time, time) from public, anon;
grant execute on function public.create_poll_slot(uuid, text, uuid[], integer, time, time) to authenticated;
