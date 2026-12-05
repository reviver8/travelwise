-- Store a complete geographic point when an idea came from a place result.
alter table public.ideas
  add column latitude double precision,
  add column longitude double precision,
  add constraint ideas_coordinates_pair_check
    check ((latitude is null) = (longitude is null)),
  add constraint ideas_latitude_range_check
    check (latitude is null or latitude between -90 and 90),
  add constraint ideas_longitude_range_check
    check (longitude is null or longitude between -180 and 180);

-- Match only the exact curated location names already paired with coordinates in the app.
update public.ideas
set latitude = 35.6585, longitude = 139.7022
where title = 'Shibuya Sky (Scramble Square)' and latitude is null
  and (address = '' or address = '2-24-12 Shibuya, Shibuya City, Tokyo')
  and exists (select 1 from public.trips t where t.id = ideas.trip_id and t.destination ilike '%tokyo%');
update public.ideas
set latitude = 35.6764, longitude = 139.6993
where title = 'Meiji Jingu' and latitude is null
  and (address = '' or address = '1-1 Yoyogikamizonocho, Shibuya City, Tokyo')
  and exists (select 1 from public.trips t where t.id = ideas.trip_id and t.destination ilike '%tokyo%');
update public.ideas
set latitude = 35.6655, longitude = 139.7707
where title = 'Tsukiji Outer Market' and latitude is null
  and (address = '' or address = '4-16-2 Tsukiji, Chuo City, Tokyo')
  and exists (select 1 from public.trips t where t.id = ideas.trip_id and t.destination ilike '%tokyo%');
update public.ideas
set latitude = 35.6491, longitude = 139.7898
where title = 'teamLab Planets Tokyo' and latitude is null
  and (address = '' or address = '6-1-16 Toyosu, Koto City, Tokyo')
  and exists (select 1 from public.trips t where t.id = ideas.trip_id and t.destination ilike '%tokyo%');
