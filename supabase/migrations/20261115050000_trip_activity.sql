-- Record aggregate-safe trip activity at the same transaction boundary as each source write.
create table public.trip_activity_events (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  event_type text not null check (event_type in (
    'member_joined', 'idea_added', 'poll_created', 'vote_cast', 'stop_scheduled'
  )),
  occurred_at timestamptz not null default clock_timestamp(),
  -- Internal deduplication key; it is never returned by the dashboard function.
  source_key text not null,
  unique (trip_id, event_type, source_key)
);

create index trip_activity_events_trip_time_idx
  on public.trip_activity_events (trip_id, occurred_at desc, id desc);

alter table public.trip_activity_events enable row level security;
revoke all on public.trip_activity_events from public, anon, authenticated;

create table public.trip_activity_tracking (
  singleton boolean primary key default true check (singleton),
  started_at timestamptz not null default clock_timestamp()
);
alter table public.trip_activity_tracking enable row level security;
revoke all on public.trip_activity_tracking from public, anon, authenticated;
insert into public.trip_activity_tracking (singleton) values (true);

-- Sample ideas and polls are provisioned by the demo factory, not entered by users.
create schema travelwise_internal;
grant usage on schema travelwise_internal to authenticated;
alter function public.create_demo_trip() set schema travelwise_internal;

create function public.create_demo_trip()
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_previous text := current_setting('travelwise.activity_source', true);
  v_trip_id uuid;
begin
  perform set_config('travelwise.activity_source', 'demo_seed', true);
  v_trip_id := travelwise_internal.create_demo_trip();
  perform set_config('travelwise.activity_source', coalesce(v_previous, ''), true);
  return v_trip_id;
end;
$$;

revoke execute on function public.create_demo_trip() from public, anon;
grant execute on function public.create_demo_trip() to authenticated;

create function public.record_trip_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trip_id uuid;
  v_event_type text;
  v_source_key text;
begin
  if current_setting('travelwise.activity_source', true) = 'demo_seed' then
    return new;
  end if;

  if tg_table_name = 'trip_members' then
    if new.role <> 'member' then return new; end if;
    v_trip_id := new.trip_id;
    v_event_type := 'member_joined';
    v_source_key := new.user_id::text || ':' || new.joined_at::text;
  elsif tg_table_name = 'ideas' then
    v_trip_id := new.trip_id;
    v_event_type := 'idea_added';
    v_source_key := new.id::text;
  elsif tg_table_name = 'polls' then
    v_trip_id := new.trip_id;
    v_event_type := 'poll_created';
    v_source_key := new.id::text;
  elsif tg_table_name = 'votes' then
    -- INSERT only: changing an existing vote must not produce another event.
    select p.trip_id into v_trip_id from public.polls p where p.id = new.poll_id;
    if not found then return new; end if;
    v_event_type := 'vote_cast';
    v_source_key := new.poll_id::text || ':' || new.user_id::text;
  elsif tg_table_name = 'itinerary_items' then
    if new.status <> 'confirmed' or new.source_poll_id is null then return new; end if;
    v_trip_id := new.trip_id;
    v_event_type := 'stop_scheduled';
    v_source_key := new.source_poll_id::text;
  else
    return new;
  end if;

  insert into public.trip_activity_events (trip_id, event_type, source_key)
  values (v_trip_id, v_event_type, v_source_key)
  on conflict (trip_id, event_type, source_key) do nothing;
  return new;
end;
$$;

create trigger trip_members_activity_insert
  after insert on public.trip_members
  for each row execute function public.record_trip_activity();
create trigger ideas_activity_insert
  after insert on public.ideas
  for each row execute function public.record_trip_activity();
create trigger polls_activity_insert
  after insert on public.polls
  for each row execute function public.record_trip_activity();
create trigger votes_activity_insert
  after insert on public.votes
  for each row execute function public.record_trip_activity();
create trigger itinerary_items_activity_insert
  after insert on public.itinerary_items
  for each row execute function public.record_trip_activity();

revoke execute on function public.record_trip_activity() from public, anon, authenticated;

create function public.get_trip_activity(p_trip_id uuid)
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
      'stop_scheduled', count(*) filter (where e.event_type = 'stop_scheduled')
    ),
    'recent', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', recent.id::text,
        'event_type', recent.event_type,
        'occurred_at', recent.occurred_at
      ) order by recent.occurred_at desc, recent.id desc)
      from (
        select a.id, a.event_type, a.occurred_at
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
