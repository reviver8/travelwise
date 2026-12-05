-- Stops scheduled straight from an idea (no poll) are logged as scheduled too.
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
    if new.status <> 'confirmed' or (new.source_poll_id is null and new.source_idea_id is null) then
      return new;
    end if;
    v_trip_id := new.trip_id;
    v_event_type := 'stop_scheduled';
    v_source_key := coalesce(new.source_poll_id, new.source_idea_id)::text;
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
