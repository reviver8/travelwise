-- Organizers can nudge members who have not voted on an open poll. Each nudge is logged as a
-- reminder_sent activity event, and a poll can be nudged at most once every six hours.
alter table public.trip_activity_events
  drop constraint if exists trip_activity_events_event_type_check;
alter table public.trip_activity_events
  add constraint trip_activity_events_event_type_check check (event_type in (
    'member_joined', 'idea_added', 'poll_created', 'vote_cast', 'stop_scheduled',
    'member_removed', 'idea_removed', 'stop_removed', 'reminder_sent'
  ));

-- Returns how many non-organizer members still have no vote on the poll. Organizers only.
create function public.remind_non_voters(p_poll_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_poll public.polls%rowtype;
  v_pending integer;
  v_last_sent timestamptz;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;

  -- Lock the poll so two organizers cannot both pass the rate limit at once.
  select * into v_poll from public.polls where id = p_poll_id for update;
  if not found then raise exception 'Poll not found'; end if;
  if not public.is_trip_organizer(v_poll.trip_id) then
    raise exception 'Organizer access required';
  end if;
  if v_poll.cancelled_at is not null or v_poll.resolved_at is not null or v_poll.closes_at <= clock_timestamp() then
    raise exception 'Poll is not open';
  end if;

  select max(e.occurred_at) into v_last_sent
  from public.trip_activity_events e
  where e.trip_id = v_poll.trip_id
    and e.event_type = 'reminder_sent'
    and e.source_key like p_poll_id::text || ':%';
  if v_last_sent is not null and v_last_sent > clock_timestamp() - interval '6 hours' then
    raise exception 'This poll was reminded recently. Try again later.';
  end if;

  select count(*) into v_pending
  from public.trip_members m
  where m.trip_id = v_poll.trip_id
    and m.role <> 'organizer'
    and not exists (
      select 1 from public.votes v
      where v.poll_id = p_poll_id and v.user_id = m.user_id
    );
  if v_pending = 0 then raise exception 'Everyone has already voted'; end if;

  insert into public.trip_activity_events (trip_id, event_type, source_key, subject)
  values (
    v_poll.trip_id,
    'reminder_sent',
    p_poll_id::text || ':' || clock_timestamp()::text,
    left(v_poll.question, 120)
  );

  return v_pending;
end;
$$;

revoke execute on function public.remind_non_voters(uuid) from public, anon;
grant execute on function public.remind_non_voters(uuid) to authenticated;

-- Same output and access rules as before, plus the reminder count.
create or replace function public.get_trip_activity(p_trip_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if not public.is_trip_organizer(p_trip_id) then
    raise exception 'Organizer access required';
  end if;

  select jsonb_build_object(
    'counts', jsonb_build_object(
      'member_joined', count(*) filter (where e.event_type = 'member_joined'),
      'idea_added', count(*) filter (where e.event_type = 'idea_added'),
      'poll_created', count(*) filter (where e.event_type = 'poll_created'),
      'vote_cast', count(*) filter (where e.event_type = 'vote_cast'),
      'stop_scheduled', count(*) filter (where e.event_type = 'stop_scheduled'),
      'member_removed', count(*) filter (where e.event_type = 'member_removed'),
      'idea_removed', count(*) filter (where e.event_type = 'idea_removed'),
      'stop_removed', count(*) filter (where e.event_type = 'stop_removed'),
      'reminder_sent', count(*) filter (where e.event_type = 'reminder_sent')
    ),
    'recent', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', recent.id::text,
        'event_type', recent.event_type,
        'subject', recent.subject,
        'occurred_at', recent.occurred_at
      ) order by recent.occurred_at desc, recent.id desc)
      from (
        select a.id, a.event_type, a.subject, a.occurred_at
        from public.trip_activity_events a
        where a.trip_id = p_trip_id
        order by a.occurred_at desc, a.id desc
        limit 25
      ) recent
    ), '[]'::jsonb),
    'tracking_started_at', (select t.started_at from public.trip_activity_tracking t where t.singleton)
  ) into v_result
  from public.trip_activity_events e
  where e.trip_id = p_trip_id;

  return v_result;
end;
$$;

revoke execute on function public.get_trip_activity(uuid) from public, anon;
grant execute on function public.get_trip_activity(uuid) to authenticated;
