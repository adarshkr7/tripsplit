# TripSplit — Collaborative Multi-Stop Trip Planner & Smart Expense Settlement

> **Built for GDG IIT Patna × Hack2Skill — TripSplit (Solo Competition Build)**  
> **Live App:** [https://tripsplit-sepia.vercel.app](https://tripsplit-sepia.vercel.app)  
> **Repository:** `https://github.com/adarshkr7/tripsplit`

Group trips usually fall apart across fragmented chat threads, static spreadsheets, and messy post-trip IOUs. **TripSplit** unifies collaborative multi-stop route planning, real-time member collaboration, temporal expense tracking (with automatic late-joiner & early-leaver protection), and provably minimal debt settlement in one mobile-first web application.

---

## Table of Contents
1. [Core Features (Section 4)](#core-features-section-4)
2. [Extra Features Implemented (Section 6 & 10)](#extra-features-implemented-section-6--10)
3. [Architecture & Project Structure](#architecture--project-structure)
4. [Technical Deep Dive: Financial & Concurrency Algorithms](#technical-deep-dive-financial--concurrency-algorithms)
5. [Section 5 Edge-Case Coverage Matrix](#section-5-edge-case-coverage-matrix)
6. [Database Schema & Security (PostgreSQL + RLS)](#database-schema--security-postgresql--rls)
7. [Tech Stack & Declared Open-Source Libraries](#tech-stack--declared-open-source-libraries)
8. [Local Setup & Environment Variables](#local-setup--environment-variables)
9. [Running Tests & Verification](#running-tests--verification)

---

## Core Features (Section 4)

### 1. Multi-User Trip & Group Management
- **Create Trips:** Set trip name, origin, destination, start/end dates, base currency (`INR`, `USD`, `EUR`, `GBP`, `THB`, `AED`, `JPY`), and optional budget cap.
- **Frictionless Invite & Join (`/join/[code]`):** Shareable invite URL and unique 6-character join code powered by **Supabase Anonymous Auth** (no email-verification barrier for friends or evaluators).
- **Temporal Membership Tracking:** Every member records a `joined_at` date and optional `left_at` exit date.
- **Role-Based Permissions:**
  - **Trip Admin:** Manages member exit dates (`Mark Left` / `Reactivate`), adds companion members, toggles date-exclusion overrides on expenses, and closes/reopens the trip for final settlement.
  - **Member:** Collaborates on the shared route, edits travel modes, logs expenses, edits their own UPI ID, and records settlements.

### 2. Multi-Stop Route Planning
- **Origin → Intermediate Stops → Destination:** Supports any number of intermediate stops added at the end or **inserted directly between any two consecutive stops** (e.g., inserting *Ajmer* between *Jaipur* and *Pushkar*).
- **Drag-and-Drop Reordering:** Reorder stops smoothly on desktop and touch devices via `@dnd-kit`.
- **6 Travel Modes Per Leg:** Every consecutive leg supports `Car / Cab`, `Bus`, `Train`, `Flight`, `Bike / Scooter`, and `Walking`.
- **Rich Stop Metadata:** Each stop carries planned arrival/departure timestamps, stay duration, coordinates, and shared group notes.

### 3. Temporal Expense Tracking
- **Quick Mobile-First Entry:** Log expenses with title, amount, category (`stay`, `food`, `transport`, `activities`, `shopping`, `other`), date, optional linked stop, single payer, and fixed/advance cost toggle.
- **Split Modes:** Supports **Equal** and **Exact** splits (required) plus **Shares** and **Percentage (%)** splits.
- **Late-Joiner & Early-Leaver Protection:** Automatically excludes members whose `joined_at` is after the expense date or whose `left_at` is before the expense date, while letting the Trip Admin explicitly override exclusions per expense.
- **Zero-Drift Rounding:** Split shares always sum strictly to `100%` of the expense total to the exact paisa/cent.

### 4. Live Running Balances & End-of-Trip Analytics
- **Live Net Balances:** Real-time running balance cards (`+` owed to member, `-` owes money) visible throughout the trip.
- **End-of-Trip Settlement Dashboard:** When the Admin closes the trip (locking expense mutations until reopened), TripSplit presents:
  - Total trip cost and per-person average spend
  - **Category-wise breakdown** (Recharts Donut chart)
  - **Day-wise spending trend** (Recharts Area chart)
  - **Paid vs. Actually Consumed** table and grouped bar chart
  - **Minimized Settlement Plan** showing exact `From → To` transfers

---

## Extra Features Implemented (Section 6 & 10)

> Every extra feature listed below is fully wired into the application and works end-to-end without requiring paid API keys:

1. **One-Click Rajasthan Demo Sandbox + Interactive Persona Switcher**
   - Clicking **"Try Pre-Filled Rajasthan Demo (No Signup)"** on the home page calls the PostgreSQL RPC `clone_rajasthan_demo()` to create an isolated trip copy for the evaluator's session (`Delhi → Jaipur → Ajmer → Pushkar → Udaipur`, `Aman [Admin]`, `Riya`, `Karan`, and Day-4 late joiner `Neha`, with the ₹9,000 fixed hotel, ₹2,400 dinner, and ₹1,200 scooter expenses).
   - A top **Demo Persona Switcher** lets a single evaluator toggle perspectives (`Aman [Admin]` vs. `Neha [Late Joiner]`) in one click to verify role restrictions and late-joiner behavior without opening 4 devices.

2. **Interactive Multi-Stop Route Map + Mode-Coded Polylines & ETAs**
   - Built with **MapLibre GL JS**, **OpenFreeMap** vector tiles (`tiles.openfreemap.org/styles/liberty`), and **Photon** typo-tolerant place autocomplete (`photon.komoot.io`) — completely keyless with zero map view quotas.
   - Plots numbered markers and leg polylines styled by travel mode (e.g., dashed indigo for train, solid blue for cab, amber for bus, emerald for bike).
   - Calls `/api/directions` (OpenRouteService when configured, falling back automatically to **mode-aware Haversine distance & ETA estimation**) so distance/duration pills always work.

3. **Exact Subset-Sum Partition DP + "Debt Simplification Proof" Panel**
   - Replaces naive greedy matching with an **Exact Subset-Sum Partition Dynamic Programming** solver (`src/lib/finance/settlement.ts`) for up to `15` active non-zero balances (with automatic `O(k log k)` greedy fallback for larger groups).
   - Displays a **"Debt Simplification Proof"** metric comparing raw pairwise debts vs. minimized transfers (e.g., proving circular `A → B → C → A` chains collapsed into the mathematical minimum).

4. **India-Ready Triple-Mode UPI Settlement Drawer (`src/components/UpiSettlementDrawer.tsx`)**
   - Clicking **"Settle / QR"** on any transfer opens a 3-mode settlement workflow:
     1. **Dynamic Scannable UPI QR** (`upi://pay?pa=...&pn=...&am=...&cu=INR&tn=...`) with **"Save QR to Gallery"** PNG download (bypassing mobile browser `upi://` intent restrictions).
     2. **One-Tap Copy VPA & Exact Amount** guided fallback with a reminder about bank-verified CBS legal names.
     3. **Mobile Deep-Link + "Mark as Settled"** reconciliation recording UPI/Cash/Bank repayments and optional UTR notes into `settlements` to update live balances immediately.

5. **Real-Time Collaboration, Live Presence & Optimistic Concurrency**
   - Subscribes to **Supabase Realtime** (`postgres_changes` across all trip tables + **Presence** tracking live online members).
   - Uses `COLLATE "C"` lexicographic fractional indexing (`src/lib/finance/fractional.ts`) and integer `version` optimistic locking so simultaneous edits never silently overwrite each other or scramble stop order.

6. **Cached AI Stop Guide & Natural-Language Expense Draft (Strictly Non-Financial)**
   - **Stop Guide (`/api/ai/stop-guide`):** Suggests places to visit, local dishes, and logistics tips per stop using `@google/genai` (`gemini-3.5-flash-lite` / `gemini-2.5-flash-lite` with Zod-validated JSON Structured Outputs), globally cached in `stop_ai_guides` and backed by curated static Indian city guides (`src/lib/ai/staticGuides.ts`).
   - **NL Expense Draft (`/api/ai/expense-draft`):** Converts quick text like `"Riya paid 2400 for Jaipur dinner"` into editable form fields—**never** computing money or splits via LLM.

7. **Multi-Currency FX Snapshots, Budget Burn Gauge, Audit Drawer & Exports**
   - **Multi-Currency FX:** Logs expenses in foreign currencies (`USD`, `EUR`, `GBP`, `THB`, `AED`, `JPY`) using the keyless **Frankfurter v2 API** (`api.frankfurter.dev/v2`) and locks the conversion snapshot on the expense row.
   - **Member Audit Drawer:** Tap any member's running balance card to inspect every expense's paid/consumed impact and override badges.
   - **Budget Burn Gauge & Cost-Per-Stop Chart:** Optional trip budget progress bar and stop-linked spending breakdown.
   - **Live Activity Feed (`trip_activities`):** Chronological collaboration log.
   - **One-Tap Exports:** Copy formatted **WhatsApp Settlement Summary**, export **CSV** ledger, or print a clean **PDF Report** (`@media print`).

---

## Architecture & Project Structure

```
TripSplit/
├── supabase/migrations/
│   ├── 001_init.sql                 # 9 Postgres tables, COLLATE "C" index, RLS policies, 5 atomic RPCs
│   ├── 002_grants.sql               # Role privileges for authenticated sessions
│   └── 003_security_hardening.sql   # Privilege-escalation trigger guard, active-trip locks & RPC-only expense writes
├── tests/integration/
│   └── db-security-concurrency.test.ts # Multi-user RLS, rollback & concurrency tests against live PostgreSQL
├── src/
│   ├── lib/
│   │   ├── finance/                 # Pure deterministic TypeScript engine (0 UI/LLM dependencies)
│   │   │   ├── types.ts             # Domain types
│   │   │   ├── eligibility.ts       # Temporal [joined_at, left_at] + fixed-cost eligibility rules
│   │   │   ├── splitter.ts          # Minor-unit parsing, FNV-1a remainder rotation, Exact/Shares/% splits
│   │   │   ├── settlement.ts        # Net aggregation, Exact Subset-Sum Partition DP & greedy fallback
│   │   │   ├── fractional.ts        # ASCII base-62 fractional indexing (COLLATE "C" parity)
│   │   │   ├── haversine.ts         # Mode detour factors, average speeds & ETA estimation
│   │   │   ├── analytics.ts         # Category, day-wise, stop-wise & per-member audit aggregations
│   │   │   └── __tests__/
│   │   │       ├── finance.test.ts          # Vitest unit suite covering all Section 5 & Section 9 scenarios
│   │   │       └── finance.property.test.ts # 2,500+ randomized trials & independent DP oracle verification
│   │   ├── ai/staticGuides.ts       # Offline-safe curated Indian stop guides
│   │   └── supabase/                # Browser & Server SSR Supabase clients
│   ├── hooks/useTripData.ts         # Realtime subscriptions, Presence, optimistic conflict handling
│   ├── components/
│   │   ├── PlaceAutocomplete.tsx    # Keyless Photon geocoding search
│   │   ├── RouteMap.tsx             # MapLibre GL JS + OpenFreeMap mode-coded route visualizer
│   │   ├── RouteTab.tsx             # @dnd-kit sortable stops, mid-route insertion & leg mode picker
│   │   ├── StopGuideDrawer.tsx      # Cached AI/curated Places & Local Food drawer
│   │   ├── ExpenseDrawer.tsx        # Mobile-first expense form + NL draft + late-joiner override UI
│   │   ├── ExpensesTab.tsx          # Live net balances, budget gauge, ledger & member audit drawer
│   │   ├── AnalyticsTab.tsx         # Recharts analytics, Exact DP proof & WhatsApp/CSV/PDF exports
│   │   ├── UpiSettlementDrawer.tsx  # Triple-Mode UPI QR, VPA copy & Mark-Paid drawer
│   │   └── MembersModal.tsx         # Invite link/code, role badges, exit-date & UPI management
│   └── app/
│       ├── page.tsx                 # Landing page, Demo launcher, Create Trip & Join by Code
│       ├── join/[code]/page.tsx     # 1-tap invite onboarding with join date & optional UPI ID
│       ├── trip/[id]/page.tsx       # Collaborative Trip Workspace
│       └── api/                     # Server-side directions, AI stop-guide & NL draft handlers
└── .env.example                     # Safe template of environment variables
```

---

## Technical Deep Dive: Financial & Concurrency Algorithms

### 1. Temporal Late-Joiner & Early-Leaver Logic (`src/lib/finance/eligibility.ts`)
- Standard expenses default to eligible members where:
  ```ts
  member.joined_at <= expenseDate && (!member.left_at || member.left_at >= expenseDate)
  ```
- Upfront fixed costs (`is_fixed_cost = true`) also allow pre-trip bookings dated on or before `tripStartDate` to select Day-1 committed members (`member.joined_at <= tripStartDate`), while still protecting mid-trip joiners from earlier-day bookings.
- Ineligible members remain visible in a collapsed **"Excluded by trip dates"** drawer with `Joined YYYY-MM-DD` / `Left YYYY-MM-DD` badges; only the **Trip Admin** can toggle them in with an audited `override_reason`.
- Saved `expense_splits` rows act as **immutable snapshots**, so someone joining on Day 4 never retroactively alters Day 1 or Day 2 expenses.

### 2. Zero-Drift Minor-Unit Rounding Without Alphabetical Bias (`src/lib/finance/splitter.ts`)
- Currency inputs are parsed directly from decimal strings into integer minor units (e.g., `"2400.50"` → `240050` paise, stored as PostgreSQL `BIGINT`).
- For an equal split of `totalMinor` across `n` sorted participants:
  - Each receives `Math.floor(totalMinor / n)`.
  - The remaining `totalMinor % n` paise are distributed one per person starting at `fnv1a32(expenseId) % n`.
  - This guarantees `sum(shares) === totalMinor` strictly (zero floating-point drift) while eliminating alphabetical bias across repeated ₹100 / 3 splits.
- PostgreSQL RPC `save_expense_with_splits` re-asserts `SUM(share_minor) = amount_minor` server-side inside an atomic transaction before committing.

### 3. Exact Subset-Sum Partition DP Debt Simplification (`src/lib/finance/settlement.ts`)
- Net balance per member:
  ```text
  net[m] = (expensesPaid[m] + settlementsSent[m]) - (splitsOwed[m] + settlementsReceived[m])
  ```
  Self-paid shares cancel automatically (`paid - own_share`), and circular debts (`A → B → C → A`) collapse during net aggregation.
- For `k <= 15` non-zero balances, TripSplit executes bitmask Subset-Sum Partition DP to partition `k` participants into the maximum count `K` of disjoint zero-sum subgroups, guaranteeing the provable global minimum of `k - K` transfers (outperforming greedy matchers on multi-creditor subgroup trips).
- For `k > 15` (or if an operation-count guard triggers), it falls back cleanly to `O(k log k)` sorted largest-first greedy settlement.

### 4. Conflict-Free Mid-Route Stop Insertion (`src/lib/finance/fractional.ts`)
- `route_stops.sort_key` uses `text COLLATE "C"` so JavaScript string comparisons (`<` / `>`) match PostgreSQL ASCII byte sorting identically (`'0'-'9' < 'A'-'Z' < 'a'-'z'`).
- Inserting *Ajmer* between *Jaipur* (`a1`) and *Pushkar* (`a2`) generates a single jittered key (`a1...`) inside `insert_route_stop_atomic(...)`, atomically replacing leg `(Jaipur → Pushkar)` with `(Jaipur → Ajmer)` and `(Ajmer → Pushkar)` in one transaction—zero multi-row renumbering races.

---

## Section 5 Edge-Case Coverage Matrix

| # | Scenario | How TripSplit Handles It | Verified In |
| :-: | :--- | :--- | :--- |
| **1** | **Person joins mid-trip** | Day-4 joiner excluded by default on Day 1–2 expenses (`Joined YYYY-MM-DD` badge); included from Day 4 onward unless Admin overrides. | `finance.test.ts` + Live DB |
| **2** | **Person leaves early** | Admin sets `left_at`; excluded by default on later dates (`Left YYYY-MM-DD` badge). | `finance.test.ts` |
| **3** | **Partial subset split** | Only checked participants receive `expense_splits` rows; non-participants stay at `₹0` impact. | `finance.test.ts` |
| **4** | **Payer included in split** | `net = paid - consumed` automatically nets out payer's own share; never generates `Aman → Aman`. | `finance.test.ts` |
| **5** | **Amounts don't divide evenly** | Integer minor units + FNV-1a rotated remainder guarantee `sum(shares) === total` strictly. | `finance.test.ts` (`₹100 / 3`) |
| **6** | **Circular debts (`A→B→C→A`)** | Net aggregation + Exact DP collapses pure cycles to `0` transfers and asymmetric cycles to minimal transfers. | `finance.test.ts` |
| **7** | **Concurrent editing** | Atomic RPC transactions + `version` optimistic locking (`WHERE version = expected`) + Realtime sync & conflict toast. | Live Supabase E2E test |
| **8** | **Mid-route stop insertion** | `COLLATE "C"` fractional key + atomic `insert_route_stop_atomic` rewires adjacent legs cleanly. | `finance.test.ts` + Live DB |
| **9** | **Travel mode changed** | Updates `route_legs.travel_mode`, recalculates distance/ETA via `/api/directions`, updates map polyline & syncs live. | `RouteTab` + `/api/directions` |

---

## Database Schema & Security (PostgreSQL + RLS)

- **9 Tables:** `trips`, `trip_members`, `route_stops`, `route_legs`, `expenses`, `expense_splits`, `settlements`, `stop_ai_guides`, `trip_activities`.
- **Row-Level Security (RLS):** Enabled on every public table (`is_trip_member(trip_id)` / `is_trip_admin(trip_id)`), ensuring anonymous session users can only read and mutate trips they joined or demo sandboxes they created.
- **No Exposed Secrets:** Only `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` are used client-side; `GEMINI_API_KEY` and `OPENROUTESERVICE_API_KEY` remain strictly server-side in Next.js Route Handlers.

---

## Tech Stack & Declared Open-Source Libraries

In accordance with Section 10 rules, all open-source libraries used in this solo project are declared below:

- **Core Framework:** `next` (`16.5.1`), `react` (`19.3.1`), `react-dom`, `typescript`, `tailwindcss`
- **Backend & Realtime:** `@supabase/supabase-js`, `@supabase/ssr`
- **Maps & Geocoding:** `maplibre-gl` (with OpenFreeMap vector tiles and Photon geocoding)
- **Drag-and-Drop:** `@dnd-kit/core`, `@dnd-kit/sortable`, `@dnd-kit/utilities`
- **Charts, QR & Icons:** `recharts`, `qrcode`, `lucide-react`, `clsx`, `tailwind-merge`, `zod`
- **AI Suggestions (Optional, Non-Financial):** `@google/genai`
- **Testing:** `vitest`

---

## Local Setup & Environment Variables

### 1. Clone & Install
```bash
git clone https://github.com/adarshkr7/tripsplit.git
cd tripsplit
npm install
```

### 2. Configure Environment Variables
Copy `.env.example` to `.env.local`:
```env
# Supabase (Required)
NEXT_PUBLIC_SUPABASE_URL=https://your-project-id.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_your_key_here

# Optional AI Stop Guide & NL Expense Draft (Server-side only)
GEMINI_API_KEY=

# Optional OpenRouteService Directions (2,000 req/day free tier; Haversine fallback works without it)
OPENROUTESERVICE_API_KEY=
```

### 3. Provision Supabase Database
1. Open your Supabase project's **SQL Editor** and run `supabase/migrations/001_init.sql`.
2. Run `supabase/migrations/002_grants.sql` and `supabase/migrations/003_security_hardening.sql`.
3. Go to **Authentication → Sign In / Providers** and toggle **Allow anonymous sign-ins** **ON**.

### 4. Start Development Server
```bash
npm run dev
```
Open `http://localhost:3000` and click **"Try Pre-Filled Rajasthan Demo (No Signup)"** to explore immediately.

---

## Running Tests & Verification

```bash
# Run deterministic unit tests + 2,500-trial property-based finance verification
npm test

# Run multi-user RLS security, rollback & concurrency tests against live PostgreSQL (.env.local)
npm run test:integration

# Typecheck & lint
npx tsc --noEmit
npm run lint

# Production build
npm run build
```
