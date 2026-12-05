-- Let an organizer reopen a poll that was cancelled, or whose voting closed without a winner.
-- Reopening restores the open voting state used by create_poll: no resolved_at, no cancelled_at,
-- and a fresh three-day voting window. Linked ideas return to the 'poll' status.
create function public.reinstate_poll(p_poll_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_poll public.polls%rowtype;
  v_reinstatable boolean;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;

  -- Share the poll lock used by voting, resolution, cancellation, and deletion.
  select * into v_poll from public.polls where id = p_poll_id for update;
  if not found then raise exception 'Poll not found'; end if;
  if not public.is_trip_organizer(v_poll.trip_id) then
    raise exception 'Organizer access required';
  end if;
  if v_poll.deleted_at is not null then raise exception 'Poll not found'; end if;

  -- Cancelled: cancel_poll stamps cancelled_at and resolved_at, with no winner.
  -- Closed without a winner: voting ended (closes_at has passed), but the poll was never resolved.
  v_reinstatable := v_poll.winning_option_id is null and (
    v_poll.cancelled_at is not null
    or (v_poll.resolved_at is null and v_poll.closes_at <= clock_timestamp())
  );
  if not v_reinstatable then
    raise exception 'Only cancelled or closed polls without a winner can be reinstated';
  end if;

  -- Ideas are held by one unresolved poll at a time, as create_poll enforces.
  if exists (
    select 1
    from public.poll_options o
    join public.poll_options other_o on other_o.idea_id = o.idea_id
    join public.polls other_p on other_p.id = other_o.poll_id
    where o.poll_id = p_poll_id
      and o.idea_id is not null
      and other_p.id <> p_poll_id
      and other_p.resolved_at is null
  ) then
    raise exception 'An idea from this poll is already linked to another unresolved poll';
  end if;
  if exists (
    select 1
    from public.poll_options o
    join public.ideas i on i.id = o.idea_id
    where o.poll_id = p_poll_id
      and i.status not in ('open', 'proposed', 'poll')
  ) then
    raise exception 'An idea from this poll is no longer available for voting';
  end if;

  update public.ideas i
  set status = 'poll'
  where i.status in ('open', 'proposed')
    and i.id in (
      select o.idea_id
      from public.poll_options o
      where o.poll_id = p_poll_id and o.idea_id is not null
    );

  update public.polls
  set resolved_at = null,
      cancelled_at = null,
      winning_option_id = null,
      closes_at = now() + interval '3 days'
  where id = p_poll_id;
end;
$$;

revoke execute on function public.reinstate_poll(uuid) from public, anon;
grant execute on function public.reinstate_poll(uuid) to authenticated;
