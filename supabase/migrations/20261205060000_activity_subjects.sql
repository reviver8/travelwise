-- Activity rows name what changed: the idea, poll question, or stop title. Stored when recorded.
alter table public.trip_activity_events add column subject text;

create or replace function public.record_trip_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trip_id uuid;
  v_event_type text;
  v_source_key text;
  v_subject text;
begin
  if current_setting('travelwise.activity_source', true) = 'demo_seed' then
    return new;
  end if;

  if tg_table_name = 'trip_members' then
    if new.role <> 'member' then return new; end if;
    v_trip_id := new.trip_id;
    v_event_type := 'member_joined';
    v_source_key := new.user_id::text || ':' || new.joined_at::text;
    v_subject := null;
  elsif tg_table_name = 'ideas' then
    v_trip_id := new.trip_id;
    v_event_type := 'idea_added';
    v_source_key := new.id::text;
    v_subject := left(new.title, 120);
  elsif tg_table_name = 'polls' then
    v_trip_id := new.trip_id;
    v_event_type := 'poll_created';
    v_source_key := new.id::text;
    v_subject := left(new.question, 120);
  elsif tg_table_name = 'votes' then
    -- INSERT only: changing an existing vote must not produce another event.
    select p.trip_id into v_trip_id from public.polls p where p.id = new.poll_id;
    if not found then return new; end if;
    v_event_type := 'vote_cast';
    v_source_key := new.poll_id::text || ':' || new.user_id::text;
    v_subject := null;
  elsif tg_table_name = 'itinerary_items' then
    if new.status <> 'confirmed' or new.source_poll_id is null then return new; end if;
    v_trip_id := new.trip_id;
    v_event_type := 'stop_scheduled';
    v_source_key := new.source_poll_id::text;
    v_subject := left(new.title, 120);
  else
    return new;
  end if;

  insert into public.trip_activity_events (trip_id, event_type, source_key, subject)
  values (v_trip_id, v_event_type, v_source_key, v_subject)
  on conflict (trip_id, event_type, source_key) do nothing;
  return new;
end;
$$;

-- Return the subject with each recent row. Same access rules as before.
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
      'stop_scheduled', count(*) filter (where e.event_type = 'stop_scheduled')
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
