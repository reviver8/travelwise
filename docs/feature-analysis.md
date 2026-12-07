# TravelWise feature analysis

This document lists every feature in the Sprint 5 prototype, who each one serves, what use case it supports, and the value it delivers. It then ranks the features with a stated method and explains the MVP in and out decisions.

Status terms match [architecture.md](architecture.md):

- **Implemented**: built in this repository and working. Hosted backend checks were run for the trip limit and the core trip flow (see [Evidence](#evidence-and-limits)).
- **Simulated**: built as a stand-in for a real service or as demo data.
- **Planned**: not built.

Roles come from the schema: `trip_members.role` is either `organizer` or `member`. "Team" means the people building and evaluating the prototype, not trip participants.

## 1. Feature set

| ID | Feature | Serves | Use case | Value delivered | Status | Where |
|---|---|---|---|---|---|---|
| F1 | Sign-in and account creation (email and password) | Both | Get into a shared trip from any device | Access control; every other feature needs it | Implemented | `src/app/sign-in.tsx`, `src/context/auth-context.tsx` |
| F2 | Create a named, dated trip | Organizer | Start planning for a group | Creates the shared workspace | Implemented | `create_trip` RPC, `src/app/new-trip.tsx` |
| F3 | Invite link and join by code | Both | Organizer shares a link; members join without manual setup | Brings the group in with one tap; the main growth path | Implemented | `src/app/join.tsx`, `src/lib/invite-link.ts`, `join_trip`, `preview_invite` |
| F4 | Trip overview and member list with avatars | Both | See who is in the trip and what is next | Shared context | Implemented | `src/app/(tabs)/index.tsx`, `src/app/trips.tsx` |
| F5 | Ideas: suggest a place or activity, place search, likes | Both | Members propose options and show interest | Collects the options the group votes on | Implemented | `src/app/suggest.tsx`, `src/app/(tabs)/ideas.tsx`, `src/lib/place-search.ts`, `idea_likes` |
| F6 | Polls: organizer builds a poll from 2 to 8 ideas, members vote, organizer closes and resolves | Organizer creates; members vote | Decide between options as a group | Turns ideas into a decision | Implemented | `src/app/(tabs)/decisions.tsx`, `create_poll`, `votes` upsert (RLS and trigger guard), `resolve_poll`, `close_poll_voting`, `cancel_poll`, `reinstate_poll`, `delete_finished_poll` |
| F7 | Itinerary: schedule the winning idea on a day and time, overlap guard | Organizer schedules; both view | Turn the decision into a plan | The output the group came for | Implemented | `src/app/(tabs)/itinerary.tsx`, `schedule_idea`, `create_poll_slot`, overlap trigger |
| F8 | Edit schedule and remove confirmed stops | Organizer | Fix times or drop a stop after plans change | Keeps the plan current; keeps poll history | Implemented | `reschedule_itinerary_stop`, `remove_itinerary_stop` |
| F9 | Realtime refresh on trip changes | Both | See others' changes without reloading | Keeps a group in step | Implemented | `subscribeToTrip` in `src/lib/trip-api.ts` (channel `trip:<id>`) |
| F10 | Operations dashboard: activity counts, recent events, CSV export (web) | Organizer | Check how the trip is being used | Organizer insight; supports product evaluation | Implemented, in progress | `src/app/operations.tsx`, `get_trip_activity` (polls every 15 s, no Realtime) |
| F11 | Field-test outcome form and CSV for tasks T1 to T6 | Team | Record moderated test results | Evaluation evidence; no real participant data yet | Implemented, internal (behind `EXPO_PUBLIC_SHOW_FIELD_TESTS` and the Operations screen) | `src/components/test-outcomes.tsx`, `trip_test_outcomes` |
| F12 | Free plan limit: one organized trip | Organizer | Free users create one trip; premium is unlimited | The monetization boundary (see section 4) | Implemented in the database | `enforce_trip_limit` trigger, `my_plan`, `src/components/trip-limit-notice.tsx`, `src/app/plan.tsx` |
| F13 | Plan switch (`set_plan_status`) | Organizer | Try the premium plan in a demo | Lets the team test the upgrade and downgrade flow | **Simulated**: any signed-in user can self-select a plan | `set_plan_status` RPC |
| F14 | Payment provider and webhook | Organizer | Pay for premium | Revenue | **Planned**: not built | Would set `is_premium` with the service role |
| F15 | Remove a member | Organizer | Remove someone from the trip | Trip hygiene | Implemented | `remove_trip_member` RPC |
| F16 | Tokyo and Kyoto sample trip | Team | Show a populated trip in demos | Demo convenience only | **Simulated** demo data | `create_demo_trip`, `scripts/seed-tokyo-demo.sql` |
| F17 | Automated tests (unit, end to end) | Team | Catch regressions | Confidence in changes | **Planned**: none in the repo | |
| F18 | Native device builds (iOS and Android) | Both | Use the app on a phone | Reach | Implemented in code; **not run on a device** | `app.json`, `eas build` |
| F19 | Human user testing (T1 to T6) and A/B testing | Team | Validate the product with real people | Evidence for every ranking here | **Planned**: no participants yet | `example/sprint-5/Field test and demo.md` |
| F20 | Account recovery | Both | Regain access to an account | Reach | **Out**: left out by the Sprint 5 request | |

## 2. Ranking method

Every feature is scored 1 to 5 on four criteria. The scores are the team's judgment from the code and the Sprint 5 notes. No user research or usage data supports them yet.

- **Value (V):** how much the feature matters to the core goal of a group deciding and booking a trip. Weighted ×2 because it is the most important criterion.
- **Frequency (Fq):** how often a typical trip uses it.
- **Ease (E):** 6 minus effort, where effort is 1 (small) to 5 (large or risky). Higher means cheaper to deliver and keep working.
- **Dependency (D):** how many other features need it to work. A feature others depend on should ship first.

**Score = 2V + Fq + E + D**, so the maximum is 25.

| ID | Feature | V | Fq | Effort | E | D | Score |
|---|---|---|---|---|---|---|---|
| F3 | Invite link and join | 5 | 4 | 2 | 4 | 5 | **23** |
| F2 | Create trip | 5 | 3 | 2 | 4 | 5 | **22** |
| F5 | Ideas and likes | 5 | 5 | 3 | 3 | 4 | **22** |
| F1 | Sign-in | 4 | 4 | 2 | 4 | 5 | **21** |
| F7 | Itinerary scheduling | 5 | 4 | 3 | 3 | 4 | **21** |
| F6 | Polls and voting | 5 | 4 | 4 | 2 | 4 | **20** |
| F4 | Overview and member list | 3 | 4 | 1 | 5 | 3 | **18** |
| F12 | Free plan limit | 4 | 3 | 2 | 4 | 3 | **18** |
| F9 | Realtime refresh | 3 | 4 | 3 | 3 | 3 | **16** |
| F14 | Payment provider (planned) | 5 | 3 | 5 | 1 | 2 | **16** |
| F18 | Native device builds (planned) | 3 | 2 | 3 | 3 | 4 | **15** |
| F8 | Edit and remove stops | 3 | 2 | 3 | 3 | 2 | **13** |
| F17 | Automated tests (planned) | 2 | 3 | 3 | 3 | 3 | **13** |
| F13 | Plan switch (simulated) | 2 | 1 | 1 | 5 | 2 | **12** |
| F10 | Operations dashboard | 2 | 2 | 3 | 3 | 2 | **11** |
| F15 | Remove member | 2 | 1 | 2 | 4 | 1 | **10** |
| F11 | Field-test form | 2 | 1 | 3 | 3 | 1 | **9** |
| F16 | Sample trip (demo) | 1 | 1 | 1 | 5 | 1 | **9** |
| F19 | Human and A/B testing (planned) | 4 | 1 | 4 | 2 | 2 | **13** |

Note on F19: it scores high on value because it is the only way to test the other scores, but it is a research activity, not a product feature. It stays on the list so the gap is visible.

### Resulting ranked list

1. F3 Invite link and join (23)
2. F2 Create trip (22)
3. F5 Ideas and likes (22)
4. F1 Sign-in (21)
5. F7 Itinerary scheduling (21)
6. F6 Polls and voting (20)
7. F4 Overview and member list (18)
8. F12 Free plan limit (18)
9. F9 Realtime refresh (16)
10. F14 Payment provider, planned (16)
11. F18 Native device builds, planned (15)
12. F8 Edit and remove stops (13)
13. F17 Automated tests, planned (13)
14. F19 Human and A/B testing, planned (13)
15. F13 Plan switch, simulated (12)
16. F10 Operations dashboard (11)
17. F15 Remove member (10)
18. F11 Field-test form (9)
19. F16 Sample trip, demo (9)

Ties are broken in list order. The top six form the core loop: sign in, create a trip, invite, collect ideas, vote, and schedule.

## 3. MVP in and out

**In the MVP (rank 1 to 8, plus the free plan limit):**

- **F3, F2, F5, F1, F7, F6** are the core loop. Without any one of them, a group cannot go from idea to plan. Each one is implemented and was exercised in the Sprint 5 work.
- **F4** gives the shared context the group needs for every decision.
- **F12, the free plan limit,** is in the MVP because it is the monetization boundary the team chose to test. It is implemented in the database, so it holds for every way of creating a trip. See section 4.

**In the MVP, but labeled as simulated:**

- **F13, plan switch,** is needed to demonstrate the upgrade and downgrade flow without a payment provider. It is simulated, and it must not reach real users (see section 4).

**Out of the MVP, but kept in the product (implemented, lower value):**

- **F9, realtime,** and **F8, edit and remove stops,** are implemented. They matter once a group is active, but the core loop works without them.
- **F10, operations dashboard, and F11, field-test form,** are team tools. They support evaluation rather than trip planning.
- **F15, remove member,** is needed for trip hygiene but is rarely used.

**Out of the MVP, not built:**

- **F14, payments,** is planned. It is the largest value item, but it has the lowest ease score: it needs a billing provider, a verified webhook with the service role, and tax and refund rules. It waits until the simulated path is removed.
- **F18, native device builds,** is planned for testing. The code exists, but no device run has happened.
- **F17, automated tests,** is planned. There are none in the repo yet, which is a risk for the next sprint.
- **F20, account recovery,** is out by the Sprint 5 request.

**Out, as demo data only:**

- **F16, sample trip,** stays for demos and is not a product feature.

## 4. Premium trip limit and the monetization decision

The free plan lets an account organize one trip. Premium removes the limit. Only organizer memberships count, so a member of someone else's trip does not use up the free allowance.

Why this is in the MVP:

- It is the one feature that tests whether people will pay to organize more trips. That hypothesis is the monetization decision, and it is not yet tested with real users.
- It is enforced by a database trigger on `trips`, so it holds for every creation path, including `create_trip` and direct inserts. Blocked inserts return error code `53400`, and the app shows an upgrade prompt.
- It was checked end to end on the hosted project: a free user gets one trip, a premium user gets more, and downgrading keeps existing trips but blocks new ones (12 of 12 checks on the first run, the same on a second run, and a live-origin run).

**Simulated payment path (must be revoked before billing):**

- `set_plan_status(boolean)` lets any signed-in user set their own plan. That is intentional for the demo and is not billing.
- Before real users or payments, revoke the authenticated grant and allow only the service role. The webhook then needs a version that takes a user id, because the service role has no `auth.uid()`. The migration has the exact SQL as a future step.
- Until then, the premium plan has no real price, no payment record, and no protection against self-upgrade. Any test of willingness to pay has to be made without this path being presented as paid.

## 5. What was deprioritized and why

- **Payments (F14):** lowest ease, and the monetization hypothesis needs user evidence first. Building billing before evidence would spend the most effort on the least-validated assumption.
- **Native device builds (F18):** the web build is the shipped path. Device builds wait until the core loop has been tested with people.
- **Automated tests (F17):** a real gap, but it does not change what the group sees. It should be the first item of the next sprint because every other feature depends on it staying working.
- **Account recovery (F20):** removed at the Sprint 5 request.
- **Operations dashboard and field-test form (F10, F11):** useful for evaluation, but they serve the team, and the dashboard polls rather than using Realtime. Finishing them has a low payoff for the trip planning goal.
- **Sample trip (F16):** demo only.

## 6. Limits of this analysis

- **Scores are a team judgment.** They come from reading the code and the Sprint 5 notes. They should be checked against real user testing (F19), which has not started. If testing shows different priorities, re-score and re-rank.
- **No usage data.** Frequency scores assume a typical trip. No participant has run the app yet.
- **The rubric row is not in the repository.** This document answers the row as summarized by the coordinator: relationships to users, use cases and value, and a ranking with rationale.
- **Hosted status.** The hosted Supabase project and the Vercel web build were checked in the Sprint 5 evidence run. The README status table and `architecture.md` now say the same thing: deployed, with the live-page browser smoke test still to run.

## Evidence and limits

- Lint and typecheck pass on the current branch.
- The premium trip limit was run against the hosted project. The run used throwaway users, which were deleted afterwards.
- The web build was deployed to `https://travelwise-liart.vercel.app`. The home page, a deep link, the join page and the JS bundle return HTTP 200. The backend flows (sign-up, trip creation, the trip limit, invite preview) were run against the hosted project using the same origin's invite link. No browser sign-in on the live page was run.
- Native device builds were not run. No participant testing has been done.
