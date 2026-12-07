# TravelWise architecture

Status legend used in every diagram and table:

- **Implemented**: built and in this repository. Verified locally only unless the deployment section of the README says otherwise.
- **Planned**: not built.
- **Simulated**: built as a stub or sample that stands in for a real service.

## System diagram

```mermaid
flowchart LR
  subgraph Clients["Client apps (one Expo codebase)"]
    WEB["Web build (static export)<br/>Implemented"]
    NATIVE["iOS / Android via Expo<br/>Implemented in code, not deployed or tested on a device"]
  end

  subgraph App["Expo Router app (src/)"]
    ROUTES["Screens: src/app<br/>Overview, Ideas, Decisions, Itinerary, Join, Suggest, Operations"]
    CTX["Trip + auth context<br/>src/context"]
    API["Data layer<br/>src/lib/trip-api.ts"]
    OPS["Operations dashboard<br/>src/app/operations.tsx<br/>Implemented, in progress"]
    FT["Field-test form<br/>src/components/test-outcomes.tsx<br/>Implemented, behind EXPO_PUBLIC_SHOW_FIELD_TESTS"]
  end

  subgraph Supabase["Supabase (local stack for dev; hosted project not yet verified)"]
    AUTH["Auth<br/>email and password"]
    RPC["RPCs (security definer)<br/>create_trip, join by code, polls, votes,<br/>schedule and remove stops, remind_non_voters, set_plan_status,<br/>get_trip_activity"]
    RLS["Row Level Security<br/>member and organizer policies"]
    DB[("Postgres<br/>trips, members, ideas, polls, votes,<br/>itinerary, activity log, trip_test_outcomes, profiles")]
    RT["Realtime<br/>channel trip:id refreshes screens"]
    TRIG["Triggers<br/>trip limit, schedule overlap guard"]
  end

  PAY["Payment provider<br/>Planned, not built"]:::planned
  PLAN["Premium plan switch<br/>set_plan_status (Simulated: any signed-in user can self-select a plan)"]:::simulated
  SAMPLE["Tokyo and Kyoto sample trip<br/>Simulated demo data"]:::simulated
  SYNTH["Synthetic activity and test CSVs<br/>example/ (local only)"]:::simulated

  WEB --> ROUTES
  NATIVE --> ROUTES
  ROUTES --> CTX
  ROUTES --> OPS
  ROUTES --> FT
  CTX --> API
  OPS --> API
  FT --> API
  API -->|"supabase-js, publishable key"| AUTH
  API --> RPC
  API --> DB
  RPC --> DB
  RLS --> DB
  TRIG --> DB
  DB -->|"change events"| RT
  RT --> API
  PAY -.->|"planned webhook (service role)"| PLAN
  PLAN --> RPC
  SAMPLE --> DB
  SYNTH -.->|"offline analysis only"| OPS

  classDef planned stroke-dasharray: 5 5,fill:#f6f6f6,color:#555;
  classDef simulated fill:#fff4d6,stroke:#b8860b,color:#333;
```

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
  M->>S: sign in, join by invite code RPC
  S-->>M: membership created, RLS now allows trip reads
```

### 2. Ideas, poll, vote, schedule (Implemented)

```mermaid
sequenceDiagram
  participant A as Member app
  participant S as Supabase
  participant B as Organizer app
  A->>S: suggest idea (insert via RPC or table policy)
  B->>S: create poll from up to 8 ideas
  A->>S: vote RPC
  B->>S: close poll and schedule winner at day and time
  S-->>S: overlap trigger rejects conflicting stops
  S-->>A: Realtime change event, refetch itinerary
  S-->>B: Realtime change event, refetch itinerary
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

## Implemented vs planned vs simulated

| Area | Status | Where |
|---|---|---|
| Expo Router screens, one codebase for web and native | Implemented | `src/app`, `app.json` |
| Sign in, account creation, session storage | Implemented | `src/context/auth-context.tsx`, `src/lib/supabase.ts` |
| Trips, invite codes, join flow, shareable links | Implemented | `src/app/join.tsx`, `src/lib/invite-link.ts` |
| Ideas, place search | Implemented | `src/app/suggest.tsx`, `src/lib/place-search.ts` |
| Polls, votes, confirmed stops, overlap checks | Implemented | `src/app/(tabs)/decisions.tsx`, `src/app/(tabs)/itinerary.tsx`, migrations |
| Realtime refresh | Implemented | `src/lib/trip-api.ts` (channel `trip:<id>`) |
| Row Level Security and RPC authorization | Implemented | `supabase/migrations/` |
| Free plan limit of one organized trip | Implemented in database | `supabase/migrations/20261206000000_premium_trip_limit.sql` |
| Premium plan switch | **Simulated demo path**: any signed-in user can self-select a plan through `set_plan_status`. Must be revoked (authenticated off, service role on) before real billing. | same migration, `src/lib/trip-api.ts`, `src/app/plan.tsx` |
| Payment provider and webhook | **Planned**: not built | would set `is_premium` with the service role |
| Operations dashboard: counts, recent events, CSV export | Implemented, in progress | `src/app/operations.tsx`, `get_trip_activity` RPC |
| Vote reminders: organizer "Remind non-voters" on open polls (at most once per poll every six hours, logged as `reminder_sent`), and a "Needs your vote" card on Home that flags polls open over 24 hours | Implemented, in-app only: no push or email notifications | `remind_non_voters` RPC, `supabase/migrations/20261207100000_vote_reminders.sql`, `src/app/(tabs)/decisions.tsx`, `src/app/(tabs)/index.tsx` |
| Field-test outcome form and CSV | Implemented, internal only | `src/components/test-outcomes.tsx`, `trip_test_outcomes` table |
| Tokyo and Kyoto sample trip | **Simulated** demo data | `scripts/seed-tokyo-demo.sql` |
| Synthetic activity and verification files | **Simulated** test evidence, not human data | `example/` (gitignored) |
| Hosted Supabase project and public URL | **Planned**: not verified | see README, Deploying |
| Native device builds | **Planned** for testing: not run on a device | `eas build` |
| Automated tests (unit, E2E) | **Planned**: none in repo | |
| Human user testing (T1–T6) | **Planned**: no participants yet | `example/sprint-5/Field test and demo.md` |
| A/B testing | **Planned**: not started | |
