-- Pseudonymous, trip-scoped usability outcome records. Members have no access.
create table public.trip_test_outcomes (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  session_code text not null,
  participant_code text not null,
  role text not null check (role in ('organizer', 'member')),
  task_id text not null check (task_id in ('T1', 'T2', 'T3', 'T4', 'T5', 'T6')),
  evidence_kind text not null check (evidence_kind in ('participant', 'rehearsal')),
  completed boolean not null,
  elapsed_seconds integer not null check (elapsed_seconds between 0 and 86400),
  needed_help boolean not null,
  confidence integer check (confidence between 1 and 5),
  observation text not null default '' check (
    length(observation) <= 1000
    and observation !~* '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
    and observation !~* '[[:alnum:]._%+-]+@[[:alnum:].-]+\.[[:alpha:]]{2,}'
  ),
  created_at timestamptz not null default now(),
  constraint trip_test_outcomes_session_code_check
    check (session_code ~ '^[A-Z0-9][A-Z0-9_-]{1,31}$' and session_code ~ '[0-9]'),
  constraint trip_test_outcomes_participant_code_check
    check (participant_code ~ '^[A-Z0-9][A-Z0-9_-]{1,31}$' and participant_code ~ '[0-9]'),
  constraint trip_test_outcomes_attempt_key
    unique (trip_id, evidence_kind, session_code, participant_code, task_id)
);

alter table public.trip_test_outcomes enable row level security;
revoke all on public.trip_test_outcomes from public, anon, authenticated;
grant select, insert on public.trip_test_outcomes to authenticated;

create policy "Organizers read trip test outcomes" on public.trip_test_outcomes
  for select to authenticated
  using (public.is_trip_organizer(trip_id));

create policy "Organizers record trip test outcomes" on public.trip_test_outcomes
  for insert to authenticated
  with check (public.is_trip_organizer(trip_id));
