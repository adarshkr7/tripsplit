# TripSplit — Collaborative Multi-Stop Trip Planner & Smart Settlement

**Live Deployment:** *(Updating after Vercel deploy)*  
**Built for:** GDG IIT Patna × Hack2Skill — TripSplit (Solo Build)

TripSplit eliminates the chaos of group trip planning and end-of-trip spreadsheets. Friends collaborate in real time on a shared multi-stop itinerary with mixed travel modes, track shared and fixed expenses with automatic late-joiner/early-leaver protection, and settle cleanly using provably minimal transfers and India-ready UPI QR codes.

---

## Core Capabilities (Section 4)

- **Collaborative Trip & Group Management:** Create trips with name, origin, destination, dates, and base currency; invite companions via a shareable `/join/[code]` link or 6-character code; frictionless Anonymous Auth onboarding with recorded join/exit dates and **Trip Admin vs. Member** role permissions.
- **Multi-Stop Route Planner:** Support for origin, destination, and unlimited intermediate stops; drag-and-drop reordering and **mid-route insertion** between any two stops; 6 per-leg travel modes (`car`, `bus`, `train`, `flight`, `bike`, `walking`) with arrival/departure times, stay durations, and notes.
- **Temporal Expense Tracking:** Quick mobile-first entry across 6 categories (`stay`, `food`, `transport`, `activities`, `shopping`, `other`), fixed advance costs, **Equal** & **Exact** splits (plus Shares & Percentages), automatic `[joined_at, left_at]` exclusion with explicit Admin override badges, and zero-drift integer rounding.
- **Live Running Balances & End-of-Trip Analytics:** Real-time net balances per member, closed-trip summary with total & per-person spend, category breakdown chart, day-wise spending trend, paid vs. consumed comparison, and minimized debt settlement.

---

## Extra Features Implemented (Section 6 & 10)

> All extra features below are live on the deployed site and work end-to-end:

1. **One-Click Pre-Filled Rajasthan Demo Sandbox + Persona Switcher:** Evaluators can launch an isolated clone of the Section 9 *Rajasthan Trip* (`Delhi → Jaipur → Ajmer → Pushkar → Udaipur`) in one click and toggle views between `Aman (Admin)`, `Riya`, `Karan`, and `Neha (Day-4 Late Joiner)` without needing multiple accounts.
2. **Interactive Multi-Stop Route Map + Mode-Coded Legs & ETAs:** Built with **MapLibre GL JS + OpenFreeMap** vector tiles and **Photon** stop autocomplete (100% keyless), plotting numbered stops and mode-styled polylines alongside cached OpenRouteService / Haversine distance and ETA estimates.
3. **Exact Subset-Sum Partition DP + "Debt Simplification Proof" Panel:** Uses a pure TypeScript bitmask DP solver (`N <= 15` active members, with automatic greedy fallback for larger groups) to find the provable global minimum number of transfers, paired with a *"Before vs. After Simplification"* badge proving how many raw debts and circular chains (`A → B → C → A`) were collapsed.
4. **India-Ready Triple-Mode UPI Settlement Drawer:** Each transfer opens a drawer with (1) a dynamic scannable **UPI QR + Save QR to Gallery**, (2) **One-Tap Copy VPA & Exact Amount** fallback (with CBS bank-verified name guidance), and (3) mobile `upi://pay` handoff + **"Mark as Settled"** reconciliation into PostgreSQL.
5. **Real-Time Collaboration + Live Presence + Conflict-Free Reordering:** Powered by Supabase Realtime Postgres Changes and Presence channels, `@dnd-kit` drag-and-drop with `COLLATE "C"` lexicographic fractional indexing, and integer `version` optimistic locking so simultaneous edits never corrupt data.
6. **Cached AI Stop Guide & Natural-Language Expense Draft:** Server-side `@google/genai` (`gemini-3.5-flash-lite` / `gemini-2.5-flash-lite` with Zod Structured Outputs) cached per city in `stop_ai_guides` and paired with pre-bundled static Indian city fallbacks. Strictly non-financial—all money calculations are 100% deterministic TypeScript.
7. **Multi-Currency FX Snapshots, Budget Burn Gauge, Activity Feed & Exports:** Keyless Frankfurter v2 live FX conversion locked per expense, optional trip budget progress bar, chronological `trip_activities` audit log, expandable per-member balance audit drawer, one-tap **Copy WhatsApp Summary**, **CSV export**, and print-ready **PDF report**.

---

## How the Algorithms Work

### 1. Temporal Late-Joiner & Early-Leaver Logic (`src/lib/finance/eligibility.ts`)
- Every member stores `joined_at` and optional `left_at` dates.
- Standard expenses auto-select members where `joined_at <= expenseDate && (!left_at || left_at >= expenseDate)`.
- Fixed advance costs (`is_fixed_cost = true`) include Day-1 committed members even if entered prior to `start_date`, while still shielding mid-trip joiners from earlier-day bookings.
- Ineligible members appear in a collapsed *"Excluded by trip dates"* section tagged with `Joined YYYY-MM-DD` / `Left YYYY-MM-DD` badges; only a **Trip Admin** can override and explicitly include them (`override_reason` recorded on `expense_splits`).
- Historical `expense_splits` are stored as immutable snapshots so someone joining later never alters past splits.

### 2. Zero-Drift Rounding Without Alphabetical Bias (`src/lib/finance/splitter.ts`)
- All monetary values are parsed from decimal strings into integer minor units (paise/cents, stored as PostgreSQL `BIGINT`).
- Equal splits distribute `Math.floor(total / n)` and allocate the remaining `total % n` paise starting at `fnv1a32(expenseId) % n`. This guarantees `sum(shares) === total` strictly while preventing alphabetical penny skew across repeated splits.
- Server-side RPC `save_expense_with_splits` re-verifies `SUM(share_minor) = amount_minor` inside a Postgres transaction before committing.

### 3. Exact Subset-Sum Partition Debt Simplification (`src/lib/finance/settlement.ts`)
- Member net balances `net[m] = (expensesPaid + settlementsSent) - (splitsOwed + settlementsReceived)` cancel self-paid shares and collapse `A → B → C → A` cycles automatically.
- For `k <= 15` non-zero balances, TripSplit executes bitmask Subset-Sum Partition DP to maximize the count `K` of disjoint zero-sum subgroups, guaranteeing the global minimum `k - K` transfers (beating largest-first greedy on multi-creditor subgroup graphs). For `k > 15`, it falls back cleanly to `O(k log k)` greedy matching.

### 4. Conflict-Free Mid-Route Stop Insertion (`src/lib/finance/fractional.ts`)
- `route_stops.sort_key` uses `text COLLATE "C"` so inserting a stop (like *Ajmer* between *Jaipur* and *Pushkar*) generates a single ASCII-ordered fractional key inside `insert_route_stop_atomic(...)` without renumbering existing rows.

---

## Tech Stack & Declared Open-Source Libraries

- **Framework:** Next.js 16 (App Router, React 19, TypeScript) & Tailwind CSS v4
- **Database, Auth & Realtime:** `@supabase/supabase-js`, `@supabase/ssr` (PostgreSQL, Row-Level Security, Anonymous Auth, Realtime)
- **Maps & Routing:** `maplibre-gl` (OpenFreeMap tiles), Photon geocoding (`photon.komoot.io`), OpenRouteService (optional) + Haversine fallback
- **Charts, DnD, QR & Icons:** `recharts`, `@dnd-kit/core`, `@dnd-kit/sortable`, `qrcode`, `lucide-react`, `zod`
- **AI Suggestions (Non-Financial):** `@google/genai`
- **Testing:** `vitest`

---

## Local Setup & Environment Variables

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure environment variables:**  
   Copy `.env.example` to `.env.local` and fill in your Supabase project credentials:
   ```env
   NEXT_PUBLIC_SUPABASE_URL=https://your-project-id.supabase.co
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_your_key_here
   GEMINI_API_KEY=           # Optional (falls back to curated guides)
   OPENROUTESERVICE_API_KEY= # Optional (falls back to Haversine ETAs)
   ```

3. **Apply Database Migration:**  
   Run `supabase/migrations/001_init.sql` in the Supabase SQL Editor and enable **Anonymous Sign-Ins** under **Authentication → Providers**.

4. **Run Tests & Development Server:**
   ```bash
   npm test
   npm run dev
   ```
