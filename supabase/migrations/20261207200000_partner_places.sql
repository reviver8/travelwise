-- Partner ads: sponsored places that appear in the place search, labeled "Sponsored".
-- Partner rows are managed by the database owner only: signed-in users can read active rows, and
-- nobody can write them from the client. Sample partners below are simulated; there is no billing.

create table public.partner_places (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  category text not null check (category in ('Food', 'Sightseeing', 'Fun & Night', 'Shopping')),
  address text not null check (char_length(address) between 1 and 200),
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  -- Lowercase city word matched against the trip destination, for example 'tokyo' or 'kyoto'.
  destination text not null check (destination = lower(destination) and char_length(destination) between 1 and 60),
  description text not null default '' check (char_length(description) <= 280),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.partner_places enable row level security;
revoke all on public.partner_places from public, anon, authenticated;
grant select on public.partner_places to authenticated;

create policy "Signed-in users read active partners" on public.partner_places
  for select to authenticated
  using (active);

-- Impressions and selections. No client reads or writes: the RPC below is the only way in.
create table public.partner_place_events (
  id bigint generated always as identity primary key,
  partner_place_id uuid not null references public.partner_places (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  event_type text not null check (event_type in ('impression', 'selection')),
  occurred_at timestamptz not null default now()
);

create index partner_place_events_partner_idx on public.partner_place_events (partner_place_id, event_type);

alter table public.partner_place_events enable row level security;
revoke all on public.partner_place_events from public, anon, authenticated;

create or replace function public.record_partner_event(p_partner_id uuid, p_event text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if p_event not in ('impression', 'selection') then raise exception 'Unknown partner event'; end if;
  -- Inactive or unknown partners are ignored silently so a stale screen cannot error.
  if not exists (select 1 from public.partner_places where id = p_partner_id and active) then return; end if;
  insert into public.partner_place_events (partner_place_id, user_id, event_type)
  values (p_partner_id, auth.uid(), p_event);
end;
$$;

revoke all on function public.record_partner_event(uuid, text) from public, anon;
grant execute on function public.record_partner_event(uuid, text) to authenticated;

-- Sample partners (simulated). Not real businesses and not real sponsorships.
insert into public.partner_places (id, name, category, address, latitude, longitude, destination, description)
values
  ('6f1c0a10-0000-4000-8000-000000000001', 'Sample Partner: Sakura Ramen Counter', 'Food',
   '1-2-3 Nishi-Shinjuku, Shinjuku City, Tokyo', 35.6938, 139.6990, 'tokyo',
   'Sample sponsored listing for demonstration. Not a real partnership.'),
  ('6f1c0a10-0000-4000-8000-000000000002', 'Sample Partner: Skyline Observation Deck', 'Sightseeing',
   '4-5-6 Roppongi, Minato City, Tokyo', 35.6586, 139.7454, 'tokyo',
   'Sample sponsored listing for demonstration. Not a real partnership.'),
  ('6f1c0a10-0000-4000-8000-000000000003', 'Sample Partner: Higashiyama Tea House', 'Food',
   'Higashiyama Ward, Kyoto', 35.0116, 135.7681, 'kyoto',
   'Sample sponsored listing for demonstration. Not a real partnership.'),
  ('6f1c0a10-0000-4000-8000-000000000004', 'Sample Partner: Gion Night Bar', 'Fun & Night',
   'Gion, Higashiyama Ward, Kyoto', 35.0037, 135.7788, 'kyoto',
   'Sample sponsored listing for demonstration. Not a real partnership.')
on conflict (id) do nothing;
