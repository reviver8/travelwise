-- Removals leave a trace in the organizer activity log: removed friends, ideas, and confirmed stops.
alter table public.trip_activity_events
  drop constraint if exists trip_activity_events_event_type_check;
alter table public.trip_activity_events
  add constraint trip_activity_events_event_type_check check (event_type in (
    'member_joined', 'idea_added', 'poll_created', 'vote_cast', 'stop_scheduled',
    'member_removed', 'idea_removed', 'stop_removed'
  ));

create function public.record_trip_removal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event_type text;
  v_source_key text;
  v_subject text;
begin
  if current_setting('travelwise.activity_source', true) = 'demo_seed' then
    return old;
  end if;

  -- Deleting a whole trip cascades to its rows; there is nothing left to log against.
  if not exists (select 1 from public.trips t where t.id = old.trip_id) then
    return old;
  end if;

  if tg_table_name = 'trip_members' then
    if old.role <> 'member' then return old; end if;
    v_event_type := 'member_removed';
    v_source_key := old.user_id::text || ':' || clock_timestamp()::text;
    v_subject := null;
  elsif tg_table_name = 'ideas' then
    v_event_type := 'idea_removed';
    v_source_key := old.id::text;
    v_subject := left(old.title, 120);
  elsif tg_table_name = 'itinerary_items' then
    if old.status <> 'confirmed' then return old; end if;
    v_event_type := 'stop_removed';
    v_source_key := old.id::text;
    v_subject := left(old.title, 120);
  else
    return old;
  end if;

  insert into public.trip_activity_events (trip_id, event_type, source_key, subject)
  values (old.trip_id, v_event_type, v_source_key, v_subject)
  on conflict (trip_id, event_type, source_key) do nothing;
  return old;
end;
$$;

create trigger trip_members_activity_delete
  after delete on public.trip_members
  for each row when (old.role = 'member') execute function public.record_trip_removal();
create trigger ideas_activity_delete
  after delete on public.ideas
  for each row execute function public.record_trip_removal();
create trigger itinerary_items_activity_delete
  after delete on public.itinerary_items
  for each row when (old.status = 'confirmed') execute function public.record_trip_removal();

revoke execute on function public.record_trip_removal() from public, anon, authenticated;

-- Same output and access rules as before, plus the three removal counts.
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
      'stop_removed', count(*) filter (where e.event_type = 'stop_removed')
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
