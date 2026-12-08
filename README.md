# TripSplit — Collaborative Multi-Stop Trip Planner & Smart Expense Settlement

> **Built for GDG IIT Patna × Hack2Skill — TripSplit (Solo Competition Build, MIT Licensed)**  
> **Live App:** [https://tripsplit-sepia.vercel.app](https://tripsplit-sepia.vercel.app)  
> **Repository:** `https://github.com/adarshkr7/tripsplit`

Group trips usually fall apart across fragmented chat threads, static spreadsheets, and messy post-trip IOUs. **TripSplit** unifies collaborative multi-stop route planning, real-time member collaboration, append-only temporal expense accounting (with automatic late-joiner & early-leaver protection), and provably minimal debt settlement in one offline-ready web application.

---

## Screenshots

| Hero & 1-Click Demo | Multi-Stop Route & MapLibre Map |
| :---: | :---: |
| ![TripSplit Hero & Rajasthan Demo](docs/screenshots/hero-demo.png) | ![Interactive Route Map & Stops](docs/screenshots/route-map.png) |

| Balance Time Slider & "Why Do I Owe This?" | Before/After Debt Graph & UPI QR Drawer |
| :---: | :---: |
| ![Balance Time Slider & Audit Drawer](docs/screenshots/balance-slider-why.png) | ![Debt Simplification Graph & UPI QR](docs/screenshots/settlement-graph-upi.png) |

| End-of-Trip Analytics (Dark Mode) | Mobile First (`375×812`) |
| :---: | :---: |
| ![Analytics Dashboard Dark Mode](docs/screenshots/analytics-dark.png) | ![Mobile Responsive View](docs/screenshots/mobile-view.png) |

---

## Table of Contents
1. [Core Features (Section 4)](#core-features-section-4)
2. [Extra Features Implemented (Section 6 & 10)](#extra-features-implemented-section-6--10)
3. [Architecture & Project Structure](#architecture--project-structure)
4. [Technical Deep Dive: Financial & Concurrency Algorithms](#technical-deep-dive-financial--concurrency-algorithms)
5. [Security Architecture & Production Hardening](#security-architecture--production-hardening)
6. [Section 5 Edge-Case Coverage Matrix](#section-5-edge-case-coverage-matrix)
7. [Tech Stack & Declared Open-Source Libraries](#tech-stack--declared-open-source-libraries)
8. [Local Setup & Environment Variables](#local-setup--environment-variables)
9. [Running Tests, Screenshots & CI](#running-tests-screenshots--ci)

---

## Core Features (Section 4)

- **Multi-User Trip & Group Management:** Create trips with name, origin, destination, dates, base currency (`INR`, `USD`, `EUR`, `GBP`, `THB`, `AED`, `JPY`), and optional budget cap; invite via shareable `/join/[code]` link or 6-character code using frictionless **Supabase Anonymous Auth**; record `joined_at` and `left_at` dates; enforce **Trip Admin vs. Member** permissions.
- **Multi-Stop Route Planning:** Origin, destination, and unlimited intermediate stops; drag-and-drop, keyboard **Move Up / Move Down**, and **mid-route insertion** between any two consecutive stops; 6 travel modes (`car`, `bus`, `train`, `flight`, `bike`, `walking`) per leg; arrival/departure timestamps, stay durations, and notes.
- **Temporal Expense Tracking:** 6 categories (`stay`, `food`, `transport`, `activities`, `shopping`, `other`), fixed advance costs, **Equal** & **Exact** splits (plus **Shares** & **Percentage**), automatic `[joined_at, left_at]` participant exclusion with Admin-only overrides, and zero-drift integer rounding.
- **Live Running Balances & End-of-Trip Settlement:** Live net balances, closed-trip expense lock, KPI summary, category breakdown, day-wise spending trend, paid vs. consumed comparison, and minimized settlement transfers.

---

## Extra Features Implemented (Section 6 & 10)

> Every extra feature listed below works end-to-end on the deployed site:

1. **One-Click Rajasthan Demo Sandbox + Interactive Persona Switcher:** Isolated per-evaluator clone (`clone_rajasthan_demo()`) pre-seeded with both temporal edge cases—**Neha** joining Day 4 and **Karan** leaving Day 6—plus a Persona Switcher banner to preview Admin, Member, Late Joiner, and Early Leaver views in 1 click.
2. **Interactive "Before vs. After" Debt Simplification SVG Graph:** Side-by-side network visualizer (`src/components/DebtSimplificationGraph.tsx`) rendering exact Outstanding Bilateral Debts (highlighting detected `A → B → C → A` cycles in amber) alongside the Exact Subset-Sum DP Optimal Plan (`k - K` transfers) with synchronized node hover/focus highlighting.
3. **Effective Balance Time Slider & "Why Do I Owe This?" Audit Drawer:** Scrub through `Pre-Trip`, `Day 1 ... Day N`, and `Final` snapshots (respecting settlement timestamps) with inline join/leave milestone chips, plus a transparent member audit drawer displaying the net balance equation, reconciliation adjustment history, and explicitly excluded expenses (`Joined Day 4`, `Left Day 6`).
4. **Secured Multimodal AI Receipt Scanner & Itemized Splitter:** Uploads JPEG/PNG/WebP bills (validated via server-side magic-byte inspection, `4 MB` cap, trip-member auth, and Postgres rate limiting) to extract line items via Gemini, then lets users tap member chips per line item while proportionally allocating tax/tip via deterministic `splitter.ts` integer math.
5. **Admin Date-Change Reconciliation Modal & Append-Only Ledger:** Editing a member's `joined_at` / `left_at` opens a mandatory preview showing every impacted expense and member delta before atomically appending zero-sum adjustments into `expense_split_adjustments`—preserving original `expense_splits` rows 100% immutable.
6. **Interactive Multi-Stop Route Map, Boarding Buffers & Schedule Sanity Checker:** Keyless **MapLibre GL JS + OpenFreeMap + Photon** route visualizer with mode-coded polylines, mode-aware boarding buffers (`+120m` flight, `+30m` train, `+15m` bus), deterministic schedule-conflict warnings, and **Spend per Stop** pills/popups.
7. **India-Ready Triple-Mode UPI Settlement Drawer:** Dynamic scannable UPI QR + **Save QR to Gallery**, one-tap Copy VPA & Exact Amount (with CBS bank-name verification note), and mobile `upi://pay` deep-link + **Mark as Settled** persistence.
8. **Real-Time Collaboration, Expense Comments, Duplicate Guard & Undo Delete:** Supabase Realtime + Presence, per-expense comment threads (`expense_comments`), 2-hour duplicate expense warning, 8-second Undo toast for deleted expenses/stops, cached AI Stop Guide, NL Expense Draft, Shareable AI Trip Story Recap, Frankfurter multi-currency FX snapshots, WhatsApp/CSV/PDF exports, Offline PWA banner, Light/Dark theme toggle, and accessible Chart-to-Table toggles.

---

## Architecture & Project Structure

```
TripSplit/
├── .github/workflows/ci.yml         # Automated tsc, lint, unit/property tests & build CI
├── supabase/migrations/
│   ├── 001_init.sql                 # 9 core tables, COLLATE "C" index, RLS policies, atomic RPCs
│   ├── 002_grants.sql               # Role privileges for authenticated sessions
│   ├── 003_security_hardening.sql   # Privilege-escalation trigger guard, active-trip locks & RPC-only writes
│   └── 004_ledger_security_enhancements.sql # Append-only ledger, rate limiter, comments & lifecycle guards
├── tests/
│   ├── integration/db-security-concurrency.test.ts # Multi-user RLS, rollback & concurrency tests
│   └── e2e/tripsplit.spec.ts        # Playwright end-to-end & multi-context realtime tests
├── scripts/capture-screenshots.mjs  # Automated high-DPI screenshot generator
├── src/
│   ├── lib/
│   │   ├── finance/                 # Pure deterministic TypeScript engine (zero LLM money math)
│   │   │   ├── types.ts             # Domain & ledger types
│   │   │   ├── eligibility.ts       # Temporal [joined_at, left_at] + pre-trip fixed-cost rules
│   │   │   ├── splitter.ts          # Minor-unit parsing, FNV-1a remainder rotation, Equal/Exact/Weighted splits
│   │   │   ├── reconciliation.ts    # Effective splits + zero-sum date reconciliation preview
│   │   │   ├── settlement.ts        # Bilateral debt graph, cycle detector & Exact DP (k <= 16)
│   │   │   ├── fractional.ts        # ASCII base-62 fractional indexing (COLLATE "C" parity)
│   │   │   ├── haversine.ts         # Boarding buffers, ETAs & schedule sanity checker
│   │   │   ├── analytics.ts         # Effective Financial History timeline, charts & audit breakdowns
│   │   │   ├── csv.ts               # OWASP CWE-1236 formula-injection neutralization
│   │   │   └── __tests__/           # Unit suite + 2,500-trial property-based oracle tests
│   │   ├── security/apiGuard.ts     # Auth + trip membership + Postgres shared-store rate limiter
│   │   └── ai/staticGuides.ts       # Offline-safe curated Indian stop guides
│   ├── hooks/useTripData.ts         # Realtime sync, Presence, offline cache & optimistic locking
│   ├── components/                  # RouteMap, RouteTab, DebtSimplificationGraph, ExpenseDrawer, ExpensesTab, AnalyticsTab, MembersModal, UpiSettlementDrawer
│   └── app/                         # Landing, /join/[code], /trip/[id] & secured API routes
├── next.config.ts                   # Strict CSP, HSTS, X-Frame-Options, Referrer & Permissions headers
└── LICENSE                          # MIT License
```

---

## Technical Deep Dive: Financial & Concurrency Algorithms

### 1. Append-Only Reconciliation Ledger & Effective vs. Recorded History
- **Immutable Original Splits:** Historical `expense_splits` rows are never updated or deleted during post-hoc membership date edits.
- **Zero-Sum Adjustments:** When an Admin edits a member's `joined_at` or `left_at`, `previewMemberDateReconciliation(...)` recomputes affected non-overridden expenses deterministically across all impacted participants and `apply_member_date_reconciliation(...)` appends exact zero-sum `delta_minor` rows (`SUM(delta_minor) = 0` per expense) into `expense_split_adjustments`.
- **Effective vs. Recorded History:** The **Balance Time Slider** renders **Effective Financial History** (expenses dated `<= dayDate` with approved adjustments + settlements with `paid_at::date <= dayDate`, keeping Day-7 post-trip settlements out of Day-6 snapshots), while the Audit Drawer exposes **Recorded History** timestamps and Admin reasons per adjustment.

### 2. Zero-Drift Minor-Unit Rounding (`src/lib/finance/splitter.ts`)
- All amounts are parsed from decimal strings into integer minor units (`BIGINT` paise/cents).
- Equal splits allocate `Math.floor(total / n)` plus `total % n` remainder paise rotated by `fnv1a32(expenseId) % n`, guaranteeing `sum(shares) === total` without alphabetical skew.

### 3. Bilateral Debt Graph & Exact Subset-Sum Partition DP (`src/lib/finance/settlement.ts`)
- `buildDebtSimplificationModel(...)` aggregates directed effective obligations, nets opposing pairs, subtracts recorded settlements, and verifies `sum(incoming) - sum(outgoing) === net[m]` for every member.
- `solveMinimalSettlements(...)` runs minimal-subset bitmask DP up to `k <= 16` active non-zero balances to maximize disjoint zero-sum subgroups `K`, guaranteeing the provable minimum `k - K` transfers (with `O(k log k)` greedy fallback for `k > 16`).

### 4. Conflict-Free Route Ordering (`src/lib/finance/fractional.ts`)
- `route_stops.sort_key` uses `text COLLATE "C"` so JavaScript ASCII comparisons match PostgreSQL byte order identically, enabling single-row mid-route insertion inside `insert_route_stop_atomic(...)` alongside `version` optimistic locking.

---

## Security Architecture & Production Hardening

- **Database RLS & Trigger Guards:** Scoped per-command RLS across all tables; direct `trip_members` self-inserts and direct `expenses` / `expense_splits` writes are blocked (`003_security_hardening.sql`); a `BEFORE UPDATE` trigger prevents non-admins from escalating `role` or altering `joined_at` / `left_at`; `004_ledger_security_enhancements.sql` blocks removing/demoting the last Admin or hard-deleting members with financial history.
- **Shared-Store Postgres Rate Limiting:** Serverless-safe `check_and_increment_rate_limit(...)` protects `/api/ai/scan-receipt`, `/api/ai/stop-guide`, `/api/ai/expense-draft`, and `/api/ai/trip-recap` across concurrent Vercel instances, returning `429` + `Retry-After`.
- **Binary & Payload Validation:** `/api/ai/scan-receipt` enforces a `4 MB` limit, verifies JPEG/PNG/WebP magic bytes directly on the buffer, treats OCR text as untrusted data with Zod validation, and converts amounts deterministically.
- **HTTP & Export Hardening:** `next.config.ts` sets `Content-Security-Policy`, `Strict-Transport-Security`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `Permissions-Policy`. CSV exports neutralize `=`, `+`, `-`, `@`, `\t`, and `\r` formula prefixes (`src/lib/finance/csv.ts`).

---

## Section 5 Edge-Case Coverage Matrix

| # | Scenario | Behaviour & Verification |
| :-: | :--- | :--- |
| **1** | **Person joins mid-trip** | Day-4 joiner auto-excluded on Day 1–2 (`Joined YYYY-MM-DD`); verified in `finance.test.ts` + E2E. |
| **2** | **Person leaves early** | Exit date `left_at` excludes member on later dates (`Left YYYY-MM-DD`); verified in Rajasthan demo & unit tests. |
| **3** | **Partial subset split** | Only checked participants receive splits; non-participants stay at `₹0` net impact. |
| **4** | **Payer included in split** | `net = paid - consumed` nets out self-share automatically. |
| **5** | **Uneven rounding (`₹100 / 3`)** | Integer minor units + FNV-1a rotation sum strictly to `10000` paise. |
| **6** | **Circular debts (`A→B→C→A`)** | Highlighted in bilateral graph & collapsed to minimum transfers via Exact DP. |
| **7** | **Concurrent editing** | Atomic RPCs + `version` optimistic locks tested via `Promise.all` against live Postgres & 2-context Playwright E2E. |
| **8** | **Mid-route stop insertion** | `COLLATE "C"` fractional key + `insert_route_stop_atomic` rewires adjacent legs live. |
| **9** | **Travel mode changed** | Updates mode, boarding-buffered ETA, map polyline & syncs live across clients. |

---

## Tech Stack & Declared Open-Source Libraries

- **Core:** `next` (`16.5.1`), `react` (`19.3.1`), `react-dom`, `typescript`, `tailwindcss`
- **Backend:** `@supabase/supabase-js`, `@supabase/ssr`
- **Maps & Routing:** `maplibre-gl` (OpenFreeMap tiles + Photon geocoding + OpenRouteService / Haversine)
- **UI & Charts:** `recharts`, `@dnd-kit/core`, `@dnd-kit/sortable`, `@dnd-kit/utilities`, `qrcode`, `lucide-react`, `clsx`, `tailwind-merge`, `zod`
- **AI (Non-Financial Suggestions Only):** `@google/genai`
- **Testing:** `vitest`, `@playwright/test`

---

## Local Setup & Environment Variables

1. **Install dependencies:**
   ```bash
   npm install
   ```
2. **Configure `.env.local`** from `.env.example`:
   ```env
   NEXT_PUBLIC_SUPABASE_URL=https://your-project-id.supabase.co
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_your_key_here
   GEMINI_API_KEY=           # Optional (curated/template fallbacks work without it)
   OPENROUTESERVICE_API_KEY= # Optional (Haversine fallback works without it)
   ```
3. **Provision Supabase SQL Migrations (in order):**
   Run in your Supabase **SQL Editor**:
   1. `supabase/migrations/001_init.sql`
   2. `supabase/migrations/002_grants.sql`
   3. `supabase/migrations/003_security_hardening.sql`
   4. `supabase/migrations/004_ledger_security_enhancements.sql`
   Then enable **Authentication → Sign In / Providers → Allow anonymous sign-ins**.

---

## Running Tests, Screenshots & CI

```bash
npm run lint              # ESLint check
npx tsc --noEmit          # TypeScript check
npm test                  # Unit + 2,500-trial property-based financial tests
npm run test:integration  # Live PostgreSQL RLS, reconciliation, rate-limit & concurrency tests
npm run build             # Production Next.js build
npm run test:e2e          # Playwright end-to-end & multi-context realtime tests
npm run screenshots       # Capture high-DPI screenshots into docs/screenshots/
```
