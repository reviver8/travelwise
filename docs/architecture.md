# TravelWise architecture

Status legend used in every diagram and table:

- **Implemented**: built and in this repository on the current branch (`premium-trip-limit`). Hosted pieces note what was checked in the Sprint 5 evidence run.
- **Implemented on branch**: code exists on a named feature branch, not yet merged, and not yet applied to any database. Branch names are in the table.
- **Planned**: on the roadmap, not built.
- **Simulated**: built as a stub or sample that stands in for a real service.
- **Not built**: no code in the repository and not in the Sprint 5 scope. Listed so reviewers can see it was considered.

## System diagram

```mermaid
flowchart LR
  subgraph Clients["Client apps (one Expo codebase)"]
    WEB["Web build (static export)<br/>Implemented, deployed on Vercel"]
    NATIVE["iOS / Android via Expo<br/>Implemented in code, not run on a device"]
  end

  subgraph App["Expo Router app (src/)"]
    ROUTES["Screens: src/app<br/>Overview, Ideas, Decisions, Itinerary, Join, Suggest, Plan, Operations"]
    CTX["Trip + auth context<br/>src/context"]
    API["Data layer<br/>src/lib/trip-api.ts"]
    INV["Invite landing page<br/>src/app/join.tsx<br/>Implemented"]
    PS["Place search<br/>src/lib/place-search.ts<br/>Implemented: curated catalog first, live lookup second"]
    MAP["Ideas map<br/>src/components/ui/ideas-map.tsx<br/>Implemented"]
    TPL["Poll question templates<br/>src/components/poll-form.tsx<br/>Implemented, client-side"]
    OPS["Operations dashboard<br/>src/app/operations.tsx<br/>Implemented, in progress"]
    FT["Field-test form<br/>src/components/test-outcomes.tsx<br/>Implemented, behind EXPO_PUBLIC_SHOW_FIELD_TESTS"]
    REMIND["Vote reminders<br/>Needs your vote card, 24 h flag, Remind button<br/>Implemented on branch vote-reminders, in-app only"]:::branch
    ICS["Calendar export (.ics)<br/>src/lib/calendar-export.ts, organizer only<br/>Implemented on branch calendar-export-clean"]:::branch
  end

  subgraph Supabase["Supabase (hosted project linked; local stack for dev)"]
    AUTH["Auth<br/>email and password"]
    RPC["RPCs (security definer)<br/>create_trip, create_demo_trip, join_trip, preview_invite,<br/>propose_idea, remove_idea, create_poll, create_poll_slot,<br/>cancel_poll, close_poll_voting, resolve_poll, reinstate_poll,<br/>delete_finished_poll, schedule_idea, reschedule_itinerary_stop,<br/>remove_itinerary_stop, remove_trip_member, my_plan,<br/>set_plan_status, get_trip_activity, remind_non_voters, record_partner_event"]
    DIRECT["Direct table writes under RLS<br/>ideas, idea_likes, votes, trip_test_outcomes"]
    RLS["Row Level Security<br/>member and organizer policies"]
    DB[("Postgres<br/>trips, trip_members, ideas, idea_likes, polls, poll_options, votes,<br/>itinerary_days, itinerary_items, trip_activity_events, trip_test_outcomes, profiles,<br/>partner_places, partner_place_events")]
    RT["Realtime<br/>channel trip:id refreshes screens"]
    TRIG["Triggers<br/>trip limit, schedule overlap guard, vote guards, activity log"]
  end

  subgraph External["External services"]
    PHOTON["Photon geocoder<br/>photon.komoot.io, live place lookup"]:::external
    OSMTILE["OpenStreetMap tiles<br/>tile.openstreetmap.org, map images"]:::external
    VERCEL["Vercel static hosting<br/>hosts the web build"]:::external
  end

  EAS["Expo EAS builds<br/>Planned: device builds not run"]:::planned
  PAY["Payment provider and partner billing<br/>Planned, not built"]:::planned
  PLAN["Premium plan switch<br/>set_plan_status (Simulated: any signed-in user can self-select a plan)"]:::simulated
  ADS["Partner ads (Sponsored places)<br/>partner_places sample rows, no billing<br/>Simulated data, implemented on branch partner-ads-place-search"]:::branch
  SAMPLE["Tokyo and Kyoto sample trip<br/>Simulated demo data"]:::simulated
  SYNTH["Synthetic activity and test CSVs<br/>example/ (local only)"]:::simulated
  NOTBUILT["Push notifications, native .ics file sharing<br/>Not built"]:::notbuilt

  WEB --> ROUTES
  NATIVE --> ROUTES
  ROUTES --> CTX
  ROUTES --> INV
  ROUTES --> PS
  ROUTES --> MAP
  ROUTES --> TPL
  ROUTES --> OPS
  ROUTES --> FT
  ROUTES --> REMIND
  ROUTES --> ICS
  CTX --> API
  INV --> API
  OPS --> API
  FT --> API
  REMIND --> API
  ICS --> API
  PS --> API
  API -->|"supabase-js, publishable key"| AUTH
  API --> RPC
  API --> DIRECT
  PS -.->|"fallback lookup when catalog misses"| PHOTON
  PS -.->|"sponsored rows, labeled Sponsored"| ADS
  MAP -.->|"tile requests"| OSMTILE
  RPC --> DB
  DIRECT --> RLS
  RLS --> DB
  TRIG --> DB
  DB -->|"change events"| RT
  RT --> API
  VERCEL -.->|"serves"| WEB
  EAS -.->|"planned builds"| NATIVE
  PAY -.->|"planned webhook (service role)"| PLAN
  PLAN --> RPC
  ADS --> DB
  SAMPLE --> DB
  SYNTH -.->|"offline analysis only"| OPS

  classDef planned stroke-dasharray: 5 5,fill:#f6f6f6,color:#555;
  classDef simulated fill:#fff4d6,stroke:#b8860b,color:#333;
  classDef external fill:#e6f0ff,stroke:#2b6cb0,color:#1a365d;
  classDef branch fill:#eef7ee,stroke:#2f7d32,color:#1b4d1e;
  classDef notbuilt stroke-dasharray: 2 4,fill:#ffffff,stroke:#999,color:#888;
```

The full set of flows and a status table are below and in [docs/feature-analysis.md](feature-analysis.md).

## Main data flows

### 1. Create a trip and invite members (Implemented)

```mermaid
sequenceDiagram
  participant O as Organizer app
  participant S as Supabase
  participant M as Member app
  O->>S: sign in, create_trip RPC
  S-->>O: trip, organizer membership (trip limit trigger checks plan)
  O->>M: shares /join?code=... link
  M->>S: invite landing page calls preview_invite (no sign-in needed)
  S-->>M: trip name, destination, dates, member count, organizer name
  M->>S: sign in, join_trip RPC
  S-->>M: membership created, RLS now allows trip reads
```

### 2. Ideas, poll, vote, schedule (Implemented)

```mermaid
sequenceDiagram
  participant A as Member app
  participant S as Supabase
  participant B as Organizer app
  A->>S: insert idea (ideas table under RLS), then propose_idea RPC
  B->>S: create_poll RPC from up to 8 ideas
  A->>S: upsert vote (votes table under RLS; guard_poll_vote trigger checks the poll is open)
  B->>S: close_poll_voting, then resolve_poll, then schedule_idea at day and time
  S-->>S: overlap trigger rejects conflicting confirmed stops
  S-->>A: Realtime change event, refetch itinerary
  S-->>B: Realtime change event, refetch itinerary
```

### 2a. Vote reminder (Implemented on branch vote-reminders)

```mermaid
sequenceDiagram
  participant B as Organizer app
  participant S as Supabase
  participant A as Member app
  B->>S: remind_non_voters RPC (organizer only, poll must be open)
  S-->>S: at most one reminder per poll every 6 hours, logged as reminder_sent
  S-->>B: count of members who still need to vote
  A->>S: Overview loads polls the member has not voted on
  S-->>A: "Needs your vote" card; poll open over 24 hours is flagged
  Note over A,B: In-app only. No push notification is sent.
```

### 3. Operations dashboard (Implemented, in progress)

```mermaid
sequenceDiagram
  participant O as Organizer app
  participant S as Supabase
  O->>S: get_trip_activity RPC (checks organizer server-side)
  S-->>O: counts by event type plus recent events
  Note over O: Refreshes every 15 seconds while visible (polling, not Realtime)
  O->>O: Export CSV (web only, client-side file)
```

### 4. Place search with partner ads (Implemented, two sources; partner rows are sample data)

```mermaid
sequenceDiagram
  participant U as Member app
  participant C as Curated catalog (src/data)
  participant S as Supabase
  participant P as Photon geocoder
  U->>S: read partner_places rows for the trip destination (active rows only)
  S-->>U: sponsored rows, shown first and labeled Sponsored (sample partners, no billing)
  U->>C: look up typed name for the trip destination
  C-->>U: matches from the curated catalog (Tokyo and Kyoto), no network call
  U->>P: live lookup when the catalog has no match
  P-->>U: candidate places with coordinates (OpenStreetMap data)
```

### 5. Calendar export (Implemented on branch calendar-export-clean)

```mermaid
sequenceDiagram
  participant O as Organizer app
  participant S as Supabase
  O->>S: my_plan RPC (premium check, simulated plan switch)
  alt not premium
    S-->>O: plan is free, app shows the Premium notice
  else premium
    O->>O: build .ics text from confirmed stops (floating times, CRLF lines)
    alt web
      O->>O: download .ics file
    else iOS or Android
      O->>O: share the .ics text as plain text (no file sharing module yet)
    end
  end
```

## Implemented vs planned vs simulated vs not built

| Area | Status | Where |
|---|---|---|
| Expo Router screens, one codebase for web and native | Implemented | `src/app`, `app.json` |
| Sign in, account creation, session storage | Implemented | `src/context/auth-context.tsx`, `src/lib/supabase.ts` |
| Trips, invite codes, join flow, shareable links | Implemented | `src/app/join.tsx`, `src/lib/invite-link.ts` |
| Invite preview before sign-in (trip name, dates, member count, organizer name) | Implemented | `preview_invite` RPC, `src/app/join.tsx` |
| Ideas and likes | Implemented | `src/app/suggest.tsx`, `src/app/(tabs)/ideas.tsx`, `idea_likes` |
| Place search: curated catalog plus Photon live lookup | Implemented (two sources; the catalog is sample data for Tokyo and Kyoto) | `src/lib/place-search.ts`, `src/data/trip.ts` |
| Partner ads: Sponsored places in place search | Implemented on branch `partner-ads-place-search`. Sample partners only (**Simulated**), impressions and selections logged, no billing. | `20261207200000_partner_places.sql` (`partner_places`, `partner_place_events`, `record_partner_event`), `src/lib/place-search.ts`, `src/app/suggest.tsx` |
| Ideas map with OpenStreetMap tiles | Implemented | `src/components/ui/ideas-map.tsx` |
| Polls, votes, confirmed stops, overlap checks | Implemented | `src/app/(tabs)/decisions.tsx`, `src/app/(tabs)/itinerary.tsx`, migrations |
| Poll question templates (visit, eat, do, add) | Implemented, client-side | `src/components/poll-form.tsx` |
| Vote reminders: organizer nudge, "Needs your vote" card, 24 hour flag | Implemented on branch `vote-reminders`. In-app only, 6 hour limit per poll, logged as `reminder_sent`. No push notification. | `20261207100000_vote_reminders.sql` (`remind_non_voters`), `src/app/(tabs)/index.tsx`, `src/app/(tabs)/decisions.tsx` |
| Calendar export (.ics) of confirmed stops | Implemented on branch `calendar-export-clean`. Organizer only and gated by the premium check, which uses the **simulated** plan switch. Web downloads a file; native shares plain text, not a file. Times are floating (no time zone stored). | `src/lib/calendar-export.ts`, `src/components/calendar-export-button.tsx`, `src/app/(tabs)/itinerary.tsx`, `src/lib/calendar-export.test.mts` (not wired to an npm script) |
| Edit schedule and remove stops | Implemented | `reschedule_itinerary_stop`, `remove_itinerary_stop` |
| Realtime refresh | Implemented | `src/lib/trip-api.ts` (channel `trip:<id>`) |
| Row Level Security and RPC authorization | Implemented | `supabase/migrations/` |
| Free plan limit of one organized trip | Implemented in database; hosted checks run | `supabase/migrations/20261206000000_premium_trip_limit.sql` |
| Premium plan switch | **Simulated demo path**: any signed-in user can self-select a plan through `set_plan_status`. Must be revoked (authenticated off, service role on) before real billing. | same migration, `src/lib/trip-api.ts`, `src/app/plan.tsx` |
| Payment provider, webhook, and partner billing | **Planned**: not built | would set `is_premium` with the service role; partner billing would be new |
| Operations dashboard: counts, recent events, CSV export | Implemented, in progress | `src/app/operations.tsx`, `get_trip_activity` RPC |
| Field-test outcome form and CSV | Implemented, internal only | `src/components/test-outcomes.tsx`, `trip_test_outcomes` table |
| Tokyo and Kyoto sample trip | **Simulated** demo data | `create_demo_trip`, `scripts/seed-tokyo-demo.sql` |
| Synthetic activity and verification files | **Simulated** test evidence, not human data | `example/` (gitignored) |
| Web build hosting on Vercel | Implemented and deployed. The Sprint 5 evidence run checked the home page, a deep link, `/join`, and the JS bundle. A browser sign-in on the live page has not been run. | `dist/`, `EXPO_PUBLIC_APP_URL`, README Deploying |
| Hosted Supabase project | Implemented and linked. Backend checks (trip limit, trip creation, invite preview) ran against it in the Sprint 5 evidence run. The three branch migrations have not been applied to it. | `supabase/.temp/linked-project.json`, `supabase/migrations/` |
| Native device builds (iOS and Android) | **Planned** for testing: not run on a device | `eas build` |
| Automated tests (unit, E2E) | **Planned**: none wired into the repo. One unit test file exists on branch `calendar-export-clean`. | |
| Human user testing (T1 to T6) | **Planned**: no participants yet | `example/sprint-5/Field test and demo.md` |
| A/B testing | **Planned**: not started | |
| Push notifications for reminders (email, SMS, or device push) | **Not built**: reminders are in-app only | none |
| Native .ics file sharing | **Not built**: native shares plain text until a file-sharing module is added | `src/components/calendar-export-button.tsx` comment |
