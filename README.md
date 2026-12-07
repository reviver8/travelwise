# TravelWise

TravelWise is an Expo and React Native trip planner for groups. An organizer creates a trip, members join with an invite code, and the group shares ideas, votes in polls, and builds one live itinerary. The same codebase runs on the web and on iOS and Android. Data lives in Supabase (Postgres, Auth, Row Level Security, RPC functions, and Realtime).

**Status:** Sprint 5 prototype. The core flow works against the hosted Supabase project and the local stack. The web build is deployed on Vercel. A browser smoke test on the live page has not been run, and no real participant testing has been run yet. See [Status](#status) and [docs/architecture.md](docs/architecture.md) for what is implemented, planned, or simulated.

## Architecture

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

The full set of flows and a status table are in [docs/architecture.md](docs/architecture.md).

## Features

- **Trips:** create a named, dated trip. Organizers share an invite link or code. Members join by code.
- **Ideas:** members suggest places or activities with a name, category, and optional address and cost.
- **Polls:** organizers build a poll from two to eight ideas. Members vote. The organizer confirms a winner or picks among tied leaders.
- **Itinerary:** the organizer schedules a winner on a day and time. Overlapping confirmed stops are rejected. Organizers can edit or remove stops.
- **Realtime:** screens refresh when the trip changes.
- **Operations dashboard (organizers only):** activity counts, recent events, and a CSV export on web. Field-test tools are hidden unless enabled.

## Premium trip limit

- Free accounts can organize one trip. The database trigger `enforce_trip_limit` blocks a second organized trip for non-premium users. Premium users are unlimited.
- `profiles.is_premium` stores the plan. The app reads it with `my_plan()` and shows a notice at the limit (`src/components/trip-limit-notice.tsx`).
- **Simulated demo upgrade path:** `set_plan_status(boolean)` lets any signed-in user switch their own plan between free and premium, so the Upgrade and Switch buttons on the Your plan screen work for the demo. This is not billing. Anyone signed in can self-upgrade. Before real users or payments, revoke the authenticated grant and allow only the service role. The migration has the exact SQL, and the webhook then needs a version that takes a user id, because the service role has no `auth.uid()`.

## Requirements

- Node.js 20 or later and npm
- Docker, for the local Supabase stack
- Supabase CLI, run through `npx supabase`

## Setup

1. Install dependencies:

   ```bash
   npm ci
   ```

2. Copy the environment template:

   ```bash
   cp .env.example .env.local
   ```

3. Choose a backend (see [Supabase](#supabase)) and set the variables in `.env.local`.

## Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `EXPO_PUBLIC_SUPABASE_URL` | Yes | Supabase API URL. Local: `http://127.0.0.1:54321`. |
| `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Yes | Publishable (anon) key. This is safe in the client. |
| `EXPO_PUBLIC_APP_URL` | For shared links | Public web base URL, used to build invite links from native builds. |
| `EXPO_PUBLIC_SHOW_FIELD_TESTS` | No | Set to `1` to show the internal field-test form on Operations. Leave unset in production. |

Never put a `service_role` key in the app, `.env.local`, or any `EXPO_PUBLIC_` variable. Every `EXPO_PUBLIC_` value is bundled into the client.

## Supabase

### Local stack (recommended for development)

```bash
npx supabase start            # starts Postgres, Auth, Realtime, and applies supabase/migrations
npx supabase status           # shows the API URL and publishable key for .env.local
```

To reset the local database and reapply everything, run `npx supabase db reset`. Use this only on the local stack.

### Shared or hosted project

1. A project admin creates or confirms a non-production Supabase project and sets its URL and publishable key in `.env.local` or the deployment environment.
2. Link the CLI and check migration status:

   ```bash
   npx supabase link --project-ref <project-ref>
   npx supabase migration list
   ```

3. Review the pending files in `supabase/migrations/`, then apply them in timestamp order:

   ```bash
   npx supabase db push
   ```

   Do not run `supabase/seed` files or `scripts/seed-tokyo-demo.sql` against a project with real users. Seed only a dedicated test project and label it.

4. In the Supabase dashboard, set the Auth site URL and redirect URLs to your web address, including `/join`. This keeps invite links working after sign-in. Decide whether email confirmation is on, because the app shows an error when it is on and the sign-up response has no session.

## Running

```bash
npm run web       # web app at http://localhost:8081
npm run android   # Android emulator or device with Expo Go or a development build
npm run ios       # iOS simulator or device
```

Use two browser profiles, or one normal and one private window, to test as an organizer and a member at the same time.

## Deploying the web build

The web app is a static export. `app.json` sets `web.output` to `static`.

1. Confirm the environment for the build: `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `EXPO_PUBLIC_APP_URL` (the deployed address), and optionally `EXPO_PUBLIC_SHOW_FIELD_TESTS`. Set them in the host's build settings, not in source control.
2. Build locally to check for errors:

   ```bash
   npm ci
   npx expo lint
   npx tsc --noEmit
   npx expo export --platform web      # writes static files to dist/
   npx serve dist                      # optional local check of the output
   ```

3. Deploy the `dist/` folder with one of these:
   - **Expo Hosting (EAS):** `npx eas-cli@latest login`, then `npx eas-cli@latest deploy`. Run it from the repository with an authorized Expo account. The project has no `extra.eas.projectId` yet, so the first deploy will link one.
   - **Netlify or Vercel:** build command `npx expo export --platform web`, publish directory `dist`, with the `EXPO_PUBLIC_` variables set in the project settings.
4. Add the deployed address to `EXPO_PUBLIC_APP_URL` and to the Supabase Auth redirect list, then rebuild.
5. Smoke test on the deployed URL with two test accounts: create a trip, join it, add an idea, run a poll, schedule the winner, and open Operations as the organizer.

Do not describe the app as deployed until step 5 passes.

## Testing

- **Lint and types:** `npx expo lint` and `npx tsc --noEmit`. Run both before merging.
- **Whitespace check:** `git diff --check`.
- **Manual two-session walkthrough:** see the Demo flow below.
- **Synthetic API checks:** `example/sprint-5/verify-local.mjs` runs authenticated checks against a loopback Supabase instance using synthetic accounts. It is local only and gitignored with `example/`.
- **Automated unit or end-to-end tests:** none yet.

## Demo flow

1. Create a trip with a name, destination, and dates. Share its invite link from Trip Overview.
2. A member joins with the code or link and suggests a place.
3. The organizer creates a poll from **Decisions**. Members vote from their own profiles.
4. The organizer confirms the leading option and schedules it on a day that does not overlap another stop.
5. Both accounts see the stop on the shared itinerary.

## Project layout

```text
src/app/            Expo Router screens (every file is a route)
src/components/     Shared UI and feature components
src/context/        Auth and trip state
src/lib/            Supabase client, trip API, invite links, place search
supabase/migrations Ordered SQL: schema, RLS, RPCs, triggers
scripts/            Demo seed and project reset helpers
docs/               Architecture diagram and status
example/            Local-only sprint notes, test artifacts (gitignored)
```

## Status

| Area | Status |
|---|---|
| Core trip, idea, poll, vote, and itinerary flow | Implemented, verified locally |
| Realtime refresh | Implemented |
| Invite links and join by code | Implemented |
| Operations dashboard | Implemented, in progress |
| Field-test form | Implemented, internal |
| Free trip limit (one trip) | Implemented in database; enforced for organizers |
| Premium plan switch | Simulated: any signed-in user can self-select a plan. Must be revoked before billing. |
| Place search | Implemented: curated catalog plus Photon live lookup |
| Invite preview before sign-in | Implemented |
| Poll question templates | Implemented |
| Payments | Planned |
| Hosted deployment | Deployed on Vercel. Backend checks ran against the hosted project. Browser smoke test on the live page (Deploying, step 5) still to run. |
| Native device builds | Not run on a device |
| Automated tests | None |
| Human user testing | Not started; no participant data |
| A/B testing | Not started |
| Vote reminders (in-app), partner ads (sample data), calendar export (.ics) | Implemented on branches `vote-reminders`, `partner-ads-place-search`, `calendar-export-clean`. Not merged or applied to a database. Push notifications and native file sharing are not built. |

## License

See [LICENSE](LICENSE).
