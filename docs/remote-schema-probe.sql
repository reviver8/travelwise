-- TravelWise remote schema probe (READ ONLY)
--
-- Paste into the Supabase SQL editor for the remote project and run. Every statement is a SELECT.
-- It reports, for each object that our 22 migrations create, whether the object already exists.
-- It does not change anything. Run each numbered section separately so each result gets its own table.
--
-- Output: one row per expected object, with columns migration, kind, name, present (true/false).
-- Migration names are the file names in supabase/migrations/. Attribution of a few constraints and
-- policies is by name, so treat a "false" on those as a question, not a verdict.

-- =====================================================================
-- 1. Per-object presence (main result)
-- =====================================================================
with expected(migration, kind, name) as (values
  -- 20261114000000_init.sql
  ('20261114000000_init', 'table', 'profiles'),
  ('20261114000000_init', 'table', 'trips'),
  ('20261114000000_init', 'table', 'trip_members'),
  ('20261114000000_init', 'table', 'ideas'),
  ('20261114000000_init', 'table', 'idea_likes'),
  ('20261114000000_init', 'table', 'polls'),
  ('20261114000000_init', 'table', 'poll_options'),
  ('20261114000000_init', 'table', 'votes'),
  ('20261114000000_init', 'table', 'itinerary_days'),
  ('20261114000000_init', 'table', 'itinerary_items'),
  ('20261114000000_init', 'function', 'handle_new_user'),
  ('20261114000000_init', 'function', 'handle_new_trip'),
  ('20261114000000_init', 'function', 'is_trip_member'),
  ('20261114000000_init', 'function', 'is_trip_organizer'),
  ('20261114000000_init', 'function', 'join_trip'),
  ('20261114000000_init', 'function', 'propose_idea'),
  ('20261114000000_init', 'function', 'create_demo_trip'),
  ('20261114000000_init', 'index', 'ideas_trip_id_idx'),
  ('20261114000000_init', 'index', 'itinerary_items_trip_day_idx'),
  ('20261114000000_init', 'index', 'poll_options_poll_id_idx'),
  ('20261114000000_init', 'index', 'polls_trip_id_idx'),
  ('20261114000000_init', 'index', 'trip_members_user_id_idx'),
  ('20261114000000_init', 'trigger', 'on_auth_user_created'),
  ('20261114000000_init', 'trigger', 'on_trip_created'),
  ('20261114000000_init', 'policy', 'Read own and fellow members'' profiles'),
  ('20261114000000_init', 'policy', 'Update own profile'),
  ('20261114000000_init', 'policy', 'Members read trips'),
  ('20261114000000_init', 'policy', 'Signed-in users create trips'),
  ('20261114000000_init', 'policy', 'Organizers update trips'),
  -- 20261115000000_demo_flow.sql
  ('20261115000000_demo_flow', 'column', 'ideas.address'),
  ('20261115000000_demo_flow', 'column', 'ideas.price'),
  ('20261115000000_demo_flow', 'column', 'ideas.added_by'),
  ('20261115000000_demo_flow', 'column', 'ideas.source_poll_id'),
  ('20261115000000_demo_flow', 'column', 'polls.resolved_at'),
  ('20261115000000_demo_flow', 'column', 'polls.winning_option_id'),
  ('20261115000000_demo_flow', 'column', 'poll_options.is_skip'),
  ('20261115000000_demo_flow', 'constraint', 'poll_options_id_poll_id_key'),
  ('20261115000000_demo_flow', 'constraint', 'votes_option_same_poll_fk'),
  ('20261115000000_demo_flow', 'function', 'guard_poll_vote'),
  ('20261115000000_demo_flow', 'function', 'guard_poll_vote_delete'),
  ('20261115000000_demo_flow', 'function', 'resolve_poll'),
  ('20261115000000_demo_flow', 'trigger', 'votes_guard_poll_vote'),
  ('20261115000000_demo_flow', 'trigger', 'votes_guard_poll_vote_delete'),
  ('20261115000000_demo_flow', 'index', 'itinerary_items_source_poll_id_key'),
  -- 20261115010000_create_poll.sql
  ('20261115010000_create_poll', 'function', 'create_poll'),
  -- 20261115020000_create_trip.sql
  ('20261115020000_create_trip', 'function', 'create_trip'),
  -- 20261115030000_poll_lifecycle.sql
  ('20261115030000_poll_lifecycle', 'column', 'polls.cancelled_at'),
  ('20261115030000_poll_lifecycle', 'function', 'cancel_poll'),
  ('20261115030000_poll_lifecycle', 'function', 'guard_confirmed_itinerary_overlap'),
  ('20261115030000_poll_lifecycle', 'trigger', 'itinerary_items_guard_confirmed_overlap'),
  -- 20261115040000_finished_poll_actions.sql
  ('20261115040000_finished_poll_actions', 'column', 'polls.deleted_at'),
  ('20261115040000_finished_poll_actions', 'function', 'close_poll_voting'),
  ('20261115040000_finished_poll_actions', 'function', 'delete_finished_poll'),
  -- 20261115050000_trip_activity.sql
  ('20261115050000_trip_activity', 'table', 'trip_activity_events'),
  ('20261115050000_trip_activity', 'table', 'trip_activity_tracking'),
  ('20261115050000_trip_activity', 'function', 'get_trip_activity'),
  ('20261115050000_trip_activity', 'function', 'record_trip_activity'),
  ('20261115050000_trip_activity', 'index', 'trip_activity_events_trip_time_idx'),
  ('20261115050000_trip_activity', 'trigger', 'ideas_activity_insert'),
  ('20261115050000_trip_activity', 'trigger', 'itinerary_items_activity_insert'),
  ('20261115050000_trip_activity', 'trigger', 'polls_activity_insert'),
  ('20261115050000_trip_activity', 'trigger', 'trip_members_activity_insert'),
  ('20261115050000_trip_activity', 'trigger', 'votes_activity_insert'),
  -- 20261204000000_idea_coordinates.sql
  ('20261204000000_idea_coordinates', 'column', 'ideas.latitude'),
  ('20261204000000_idea_coordinates', 'column', 'ideas.longitude'),
  ('20261204000000_idea_coordinates', 'constraint', 'ideas_coordinates_pair_check'),
  ('20261204000000_idea_coordinates', 'constraint', 'ideas_latitude_range_check'),
  ('20261204000000_idea_coordinates', 'constraint', 'ideas_longitude_range_check'),
  -- 20261205000000_itinerary_stop_management.sql
  ('20261205000000_itinerary_stop_management', 'function', 'remove_itinerary_stop'),
  ('20261205000000_itinerary_stop_management', 'function', 'reschedule_itinerary_stop'),
  -- 20261205010000_trip_test_outcomes.sql
  ('20261205010000_trip_test_outcomes', 'table', 'trip_test_outcomes'),
  -- 20261205020000_invite_preview.sql
  ('20261205020000_invite_preview', 'function', 'preview_invite'),
  -- 20261205030000_reinstate_poll.sql
  ('20261205030000_reinstate_poll', 'function', 'reinstate_poll'),
  -- 20261205040000_remove_trip_member.sql
  ('20261205040000_remove_trip_member', 'function', 'remove_trip_member'),
  -- 20261205050000_poll_planned_slot.sql
  ('20261205050000_poll_planned_slot', 'column', 'polls.planned_day'),
  ('20261205050000_poll_planned_slot', 'column', 'polls.planned_start'),
  ('20261205050000_poll_planned_slot', 'column', 'polls.planned_end'),
  ('20261205050000_poll_planned_slot', 'constraint', 'polls_planned_slot_check'),
  ('20261205050000_poll_planned_slot', 'function', 'create_poll_slot'),
  -- 20261205060000_activity_subjects.sql
  ('20261205060000_activity_subjects', 'column', 'trip_activity_events.subject'),
  -- 20261205070000_remove_idea.sql
  ('20261205070000_remove_idea', 'function', 'remove_idea'),
  -- 20261205080000_harden_ideas_and_overlap.sql
  ('20261205080000_harden_ideas_and_overlap', 'function', 'guard_confirmed_itinerary_overlap'),
  -- 20261205090000_schedule_idea.sql
  ('20261205090000_schedule_idea', 'function', 'schedule_idea'),
  -- 20261205100000_invite_preview_details.sql
  ('20261205100000_invite_preview_details', 'function', 'preview_invite'),
  -- 20261205110000_activity_removals.sql
  ('20261205110000_activity_removals', 'function', 'record_trip_removal'),
  ('20261205110000_activity_removals', 'trigger', 'ideas_activity_delete'),
  ('20261205110000_activity_removals', 'trigger', 'itinerary_items_activity_delete'),
  ('20261205110000_activity_removals', 'trigger', 'trip_members_activity_delete'),
  ('20261205110000_activity_removals', 'constraint', 'trip_activity_events_event_type_check'),
  -- 20261205120000_activity_scheduled_ideas.sql
  ('20261205120000_activity_scheduled_ideas', 'function', 'record_trip_activity'),
  -- 20261206000000_premium_trip_limit.sql
  ('20261206000000_premium_trip_limit', 'column', 'profiles.is_premium'),
  ('20261206000000_premium_trip_limit', 'function', 'enforce_trip_limit'),
  ('20261206000000_premium_trip_limit', 'function', 'my_plan'),
  ('20261206000000_premium_trip_limit', 'function', 'set_plan_status'),
  ('20261206000000_premium_trip_limit', 'trigger', 'enforce_trip_limit')
),
found(kind, name) as (
  select 'table', table_name::text from information_schema.tables where table_schema = 'public'
  union all
  select 'column', table_name || '.' || column_name from information_schema.columns where table_schema = 'public'
  union all
  select 'function', p.proname::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
  union all
  select 'trigger', t.tgname::text from pg_trigger t where not t.tgisinternal
  union all
  select 'index', indexname::text from pg_indexes where schemaname = 'public'
  union all
  select 'constraint', c.conname::text from pg_constraint c join pg_namespace n on n.oid = c.connamespace where n.nspname = 'public'
  union all
  select 'policy', policyname::text from pg_policies where schemaname = 'public'
)
select e.migration, e.kind, e.name,
       exists (select 1 from found f where f.kind = e.kind and f.name = e.name) as present
from expected e
order by e.migration, e.kind, e.name;

-- =====================================================================
-- 2. Policy count per public table (covers the policies not named above)
-- =====================================================================
select tablename, count(*) as policies
from pg_policies
where schemaname = 'public'
group by tablename
order by tablename;

-- =====================================================================
-- 3. Tables and RLS state in public
-- =====================================================================
select c.relname as table_name, c.relrowsecurity as rls_enabled
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r'
order by c.relname;

-- =====================================================================
-- 4. Remote migration history (empty means no migrations recorded)
-- =====================================================================
select version, name
from supabase_migrations.schema_migrations
order by version;

-- =====================================================================
-- 5. Premium function grants (who can run set_plan_status and my_plan)
-- =====================================================================
select p.proname as function_name,
       r.rolname as grantee,
       'EXECUTE' as privilege
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
join pg_roles r on r.oid = a.grantee
where n.nspname = 'public'
  and p.proname in ('set_plan_status', 'my_plan')
  and a.privilege_type = 'EXECUTE'
order by p.proname, r.rolname;
