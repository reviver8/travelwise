-- Plans: free users may organize one trip; premium users are unlimited. The limit is enforced by a
-- trigger on public.trips, so every creation path (create_trip, create_demo_trip, direct inserts)
-- is covered. Trips that already exist are never removed; only new organizer trips are refused.

alter table public.profiles add column is_premium boolean not null default false;

-- Users may edit their name and color, but not their plan. Plan changes use the simulated demo path (see set_plan_status).
revoke update on public.profiles from authenticated;
grant update (name, color) on public.profiles to authenticated;

-- SQLSTATE 53400 (configuration_limit_exceeded) lets the app recognise the limit and show the upgrade prompt.
create or replace function public.enforce_trip_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_is_premium boolean;
  v_organized integer;
begin
  -- Server-side seeding runs without a signed-in user and is not limited.
  if auth.uid() is null then return new; end if;

  -- Serialize creation per user so two simultaneous requests cannot both pass the count.
  perform pg_advisory_xact_lock(hashtextextended('travelwise.trip-limit:' || auth.uid()::text, 0));

  select p.is_premium into v_is_premium from public.profiles p where p.id = auth.uid();
  if coalesce(v_is_premium, false) then return new; end if;

  select count(*) into v_organized
  from public.trip_members m
  where m.user_id = auth.uid() and m.role = 'organizer';

  if v_organized >= 1 then
    raise exception 'Free plans can organize 1 trip. Upgrade to Premium to create more trips.'
      using errcode = '53400';
  end if;
  return new;
end;
$$;

create trigger enforce_trip_limit
  before insert on public.trips
  for each row execute function public.enforce_trip_limit();

create or replace function public.my_plan()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_is_premium boolean;
  v_organized integer;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;

  select p.is_premium into v_is_premium from public.profiles p where p.id = auth.uid();
  select count(*) into v_organized
  from public.trip_members m
  where m.user_id = auth.uid() and m.role = 'organizer';

  return jsonb_build_object(
    'is_premium', coalesce(v_is_premium, false),
    'organized_trips', v_organized,
    'free_trip_limit', 1
  );
end;
$$;

-- SIMULATED DEMO UPGRADE PATH. There is no payment provider yet. This function lets ANY signed-in
-- user set their own is_premium, so a user can self-select the premium plan. This is intentional
-- for the Sprint 5 demo only and must not ship with real users or payments.
-- Before real billing, revoke the client grant and allow only the service role (for example, a
-- verified payment webhook). Future step, to run in a new migration:
--   revoke execute on function public.set_plan_status(boolean) from public, anon, authenticated;
--   grant execute on function public.set_plan_status(boolean) to service_role;
-- The webhook then needs a version that takes the user id, because the service role has no auth.uid().
create or replace function public.set_plan_status(p_premium boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if p_premium is null then raise exception 'Plan status is required'; end if;

  update public.profiles set is_premium = p_premium where id = auth.uid();
  return public.my_plan();
end;
$$;

revoke execute on function public.my_plan() from public, anon;
grant execute on function public.my_plan() to authenticated;
-- Simulated demo: the signed-in user may switch their own plan (see the note above).
revoke execute on function public.set_plan_status(boolean) from public, anon;
grant execute on function public.set_plan_status(boolean) to authenticated;
