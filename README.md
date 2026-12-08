<div align="center">

<img src="src/app/icon.svg" alt="TripSplit Logo" width="76" height="76" />

# TripSplit

**Collaborative multi-stop trip planning, append-only temporal expense splitting, and provably minimal settlement.**

[![Live App](https://img.shields.io/badge/Live_Demo-tripsplit--sepia.vercel.app-FA6754?style=for-the-badge&logo=vercel&logoColor=141416)](https://tripsplit-sepia.vercel.app)
[![CI](https://github.com/adarshkr7/tripsplit/actions/workflows/ci.yml/badge.svg)](https://github.com/adarshkr7/tripsplit/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-BCEBF3?style=for-the-badge)](LICENSE)
![Stack](https://img.shields.io/badge/Next.js_16_%C2%B7_React_19_%C2%B7_Supabase_%C2%B7_TypeScript-7B7FF6?style=for-the-badge)

**Solo Competition Build — GDG IIT Patna &times; Hack2Skill**

</div>

> **Instant Evaluator Sandbox (Zero Signup Required):** Open **[https://tripsplit-sepia.vercel.app](https://tripsplit-sepia.vercel.app)** and click **Try Pre-Filled Rajasthan Demo (No Signup)** to launch an isolated clone (`clone_rajasthan_demo()`) pre-populated with a 5-stop route, temporal late-joiner/early-leaver edge cases, live personas, debt graphs, and scannable UPI QR settlement.

---

## Verify Everything in 60 Seconds

Follow these 5 steps on **[tripsplit-sepia.vercel.app](https://tripsplit-sepia.vercel.app)** to inspect every core requirement and algorithmic differentiator:

1. **Launch the Rajasthan Demo:** Click **Try Pre-Filled Rajasthan Demo (No Signup)** to inspect the 6-card **Overview Bento** (`Trip Spend`, `Your Balance`, `Balance Timeline`, `Route Stops`, `Debt Collapse`, `AI Trip Copilot`) and 5-stop circuit (`Delhi -> Jaipur -> Ajmer -> Pushkar -> Udaipur`).
2. **Switch Personas & Audit Temporal Fairness:** Use the top **Demo Persona** bar (`Aman [Admin]` vs. `Neha [Joined 12-04]` vs. `Karan [Left 12-06]`), open **Expenses**, scrub the **Balance Time Slider** (`Pre-Trip` &rarr; `Day 2` &rarr; `Final`), and tap **Neha** to open **"Why does Neha owe/get this?"** verifying Day 1–2 bills (`₹9,000` hotel advance, `₹2,400` dinner) are excluded.
3. **Inspect Route Map & Mid-Route Insertion:** Open **Route & Map** to view the same-origin Web Worker MapLibre GL Esri hybrid satellite map, mode-coded leg polylines, boarding buffers (`+120m` flight, `+30m` train, `+15m` bus), and click **Insert stop here** or reorder stops via drag-and-drop / keyboard **Up / Down** controls.
4. **Verify Exact DP Debt Collapse & UPI Settlement:** Open **Settlement & Charts** to trace **Before: Bilateral Debts** (`5` raw edges) vs. **After: Exact DP Plan** (`3` optimal transfers), toggle any chart via **Show as Table**, and click **Settle / QR** to test the **Triple-Mode UPI Settlement Drawer** (`QR + Save`, `Copy VPA / Amount`, `Mark as Settled`).
5. **Test Append-Only Reconciliation & 1-Tap Quick Scan:** Open **Members** as Admin, click **Reconcile Dates** on any member to preview zero-sum adjustments before committing to `expense_split_adjustments`, or tap **Scan Bill** in the header / mobile dock (`QuickReceiptScanModal.tsx`) to extract receipt totals & line items, auto-assign `Paid by` to the active traveler, and toggle **Equal Split** vs **By Item** with integer tax/tip proration.

---

## Visual Showcase

| Landing & Rajasthan Demo CTA | Desktop Overview Bento (Dark Shell) |
| :---: | :---: |
| ![TripSplit Hero & Rajasthan Demo](docs/screenshots/hero-demo.png) | ![Desktop Overview Bento](docs/screenshots/overview-bento.png) |

| Interactive MapLibre Route & Stops | Balance Time Slider & Audit Drawer |
| :---: | :---: |
| ![Interactive Route Map & Stops](docs/screenshots/route-map.png) | ![Balance Time Slider & Audit Drawer](docs/screenshots/balance-slider-why.png) |

| Before/After Debt Graph & UPI QR Drawer | End-of-Trip Analytics & Charts |
| :---: | :---: |
| ![Debt Simplification Graph & UPI QR](docs/screenshots/settlement-graph-upi.png) | ![Analytics Dashboard](docs/screenshots/analytics-dark.png) |

| Overview Bento (Sage Presentation Frame) | Mobile Viewport (`375x812`) |
| :---: | :---: |
| ![Overview Sage Frame](docs/screenshots/overview-sage.png) | ![Mobile Responsive View](docs/screenshots/mobile-view.png) |

---

## Judging Rubric Scorecard (6-Pillar Executive Summary)

| Pillar | Concrete Proof in Repository |
| :--- | :--- |
| **Problem Statement Alignment** | Covers all Section 4 workflows (trip/member lifecycle, multi-stop routes with mid-trip inserts & 6 travel modes, temporal/fixed-cost splitting, live balances & minimal settlement), all 9 Section 5 edge cases, Section 9 pre-filled Rajasthan demo, and **zero LLM usage for financial arithmetic**. |
| **Code Quality** | Strict TypeScript (`tsc --noEmit`), framework-agnostic pure domain engine in [`src/lib/finance/`](src/lib/finance), reusable UI primitives in [`src/components/ui/Primitives.tsx`](src/components/ui/Primitives.tsx), ESLint (`0` errors / `0` warnings), and GitHub Actions CI (`npm run security:check` + build) gating every push/PR to `main`. |
| **Security** | Scoped per-command PostgreSQL RLS across 15 public tables, `BEFORE UPDATE` trigger privilege-escalation guards (`003_security_hardening.sql`), RPC-only expense, activity & append-only reconciliation writes, shared-store Postgres API rate limiting (`429 + Retry-After`), HTTP `415` Content-Type & JPEG/PNG/WebP magic-byte verification, SSRF bounds checking, CSP/HSTS headers, and OWASP CWE-1236 CSV neutralization. |
| **Efficiency** | Same-origin MapLibre Web Worker ([`public/maplibre-gl-worker.mjs`](public/maplibre-gl-worker.mjs)) keeping tile/vector parsing off the main thread, typed-array (`Float64Array`/`Int16Array`/`Int32Array`) bitmask DP for `k <= 16`, `O(1)` ASCII base-62 fractional-index stop insertion with collision healing, `Promise.all` parallel hydration, `useMemo` financial selectors, and `localStorage` offline caching. |
| **Testing** | **93 Vitest tests across 12 files** (unit, strict date, integer receipt parsing/proration, expense form helpers, FX micros, 3-way merge, SHA-256 ledger hash, category guess, settlement email, adversarial finance/API fuzzing & **2,500+** property trials), **PostgreSQL RLS Matrix & concurrency race suites** ([`rls-matrix.test.ts`](tests/integration/rls-matrix.test.ts), [`db-security-concurrency.test.ts`](tests/integration/db-security-concurrency.test.ts)), and **Playwright + `axe-core` WCAG 2.1 AA E2E suites** ([`tripsplit.spec.ts`](tests/e2e/tripsplit.spec.ts), [`a11y-devices.spec.ts`](tests/e2e/a11y-devices.spec.ts)). |
| **Accessibility** | WCAG AA contrast across dark `#161618` / `#222225` and pastel surfaces (`#FA6754`, `#BCEBF3`, `#C6D3C9`, `#FCD866`, `#7B7FF6`), Skip-to-Content link, keyboard Up/Down stop reordering, `Esc`-closable `role="dialog"` `aria-modal="true"` drawers, **Show as Table** toggles on charts, `prefers-reduced-motion` support, and `320px`/`375px` zero-overflow mobile layout. |

---

## Core Capabilities & Live Extra Features

### Core Requirements (Section 4)
- **Multi-User Trip & Role Lifecycle:** Create trips with dates, currency (`INR`, `USD`, `EUR`, `GBP`, `THB`, `AED`, `JPY`), and budget caps; invite via `/join/[code]` or rotatable join codes using frictionless **Supabase Anonymous Auth**; track `joined_at` and `left_at` dates with **Trip Admin vs. Member** enforcement.
- **Multi-Stop Route Planner:** Manage origin, destination, and unlimited intermediate stops with `@dnd-kit` drag-and-drop, keyboard **Move Up / Move Down**, mid-route insertions, stay durations, arrival/departure timestamps, and 6 travel modes (`car`, `bus`, `train`, `flight`, `bike`, `walking`).
- **Temporal Expense Tracking:** 6 expense categories (`stay`, `food`, `transport`, `activities`, `shopping`, `other`), fixed advance cost toggle, **Equal**, **Exact**, **Shares**, and **Percentage** splits, automatic `[joined_at, left_at]` exclusion with Admin-only overrides, and zero-drift integer rounding.
- **Live Running Balances & End-of-Trip Settlement:** Live member net balances, closed-trip expense lock, KPI cards, category/day/stop/paid-vs-consumed Recharts visualizations, and minimal settlement instructions.

### Extra Features Live on `tripsplit-sepia.vercel.app`
1. **Rajasthan Sandbox + 1-Click Persona Switcher:** Isolated per-visitor clone (`clone_rajasthan_demo()`) seeded with both Neha (Day-4 late joiner) and Karan (Day-6 early leaver) plus instant persona switching without switching accounts.
2. **6-Card Editorial Bento Overview & Dual Frame:** [`OverviewBento.tsx`](src/components/OverviewBento.tsx) pairs a Desktop left icon rail and Mobile floating pill dock with an outer `#161618` / `#C6D3C9` Presentation Frame Toggle and custom color-blocked SVG art.
3. **Interactive Before vs. After Debt Graph:** Side-by-side SVG visualizer ([`DebtSimplificationGraph.tsx`](src/components/DebtSimplificationGraph.tsx)) comparing bilateral obligations (highlighting circular debts) against the Exact Subset-Sum DP plan with node hover/focus tracing.
4. **Effective Balance Time Slider & Audit Drawer:** Scrub across `Pre-Trip`, `Day 1...N`, and `Final` snapshots (excluding post-trip settlements from earlier days) and open **"Why does [Member] owe/get this?"** for itemized equations and exclusions.
5. **Append-Only Date-Reconciliation Ledger:** Admins preview every affected bill and net member delta before `apply_member_date_reconciliation(...)` appends zero-sum `expense_split_adjustments` without mutating historical `expense_splits`.
6. **1-Tap Quick Scan & Split + Multimodal Receipt Scanner (`QuickReceiptScanModal.tsx`):** Direct **Scan Bill** button in desktop header and mobile bottom dock triggers camera/gallery capture, auto-assigns `paid_by` to the active traveler, parses minor-unit totals & line items (`receiptSplit.ts`), supports **Equal Split** vs **By Item** integer tax/tip proration, runs duplicate checks & 8s Undo Delete, and falls back gracefully to `ExpenseDrawer.tsx`. Also includes cached Stop Guides, NL Expense Draft, and Shareable AI Trip Recap (all strictly non-financial).
7. **Satellite Route Map, Boarding Buffers & Schedule Sanity Checker:** MapLibre GL + Esri Hybrid Satellite & place-label imagery + Photon geocoding + OpenRouteService / Haversine ETAs with boarding buffers, schedule-inversion warnings, and per-stop spend tooltips.
8. **India-Ready Triple-Mode UPI Settlement Drawer:** Generates dynamic scannable UPI QR + **Save QR to Gallery**, one-tap VPA/amount copy with CBS verification guidance, `upi://pay` links, and **Mark as Settled** persistence.
9. **Collaboration, FX, Exports & Resilience:** Supabase Realtime + Presence, per-expense comment threads, 2-hour duplicate expense warning, 8-second Undo Delete toast for expenses/stops, Frankfurter FX rate snapshots (`fx_rate_micros`), WhatsApp/CSV/PDF exports, and offline `localStorage` fallback.
10. **Placeholder Members & Claiming (`claim_placeholder_member`):** Admins pre-add guest travelers immediately assignable to expenses/stops and claimable atomically on `/join/[code]` without duplicate rows.
11. **Three-Way Field-Level Conflict Merge Modal:** Disjoint edits auto-merge via `conflictMerge.ts`; true field collisions open a side-by-side **Keep Mine / Take Theirs / Edit Merged** modal before retrying.
12. **Unified Activity Feed, Same-Day Minute Guard & QR Invites:** Append-only `trip_activity_events` timeline (`Asia/Kolkata`), clock-skew guarded `join_trip_by_code` + same-day minute eligibility, rotatable join codes, and scannable **QR Invite Pass** (`QrInviteModal.tsx`).
13. **Route Mode Inheritance, Centroid Bias & Offline Guides:** Mid-route inserts & removals inherit/re-stitch leg travel modes with collision healing, `PlaceAutocomplete` biases toward trip centroid, and `StopGuideDrawer` bundles regional Indian dishes + Wikipedia `/api/nearby-landmarks` + OSM restaurant links.
14. **Budget Burn-Rate, Expandable Transparency & Integrity:** Overview burn-rate projection gauge, per-stop spend tooltips, Quick Split Presets, Settlement Progress checklist, expandable Paid-vs-Consumed rows, deterministic **Resend / `mailto:` Settlement Email**, **SHA-256 Ledger Integrity Hash**, and optional **Google Account Linking**.

---

## How the Financial & Concurrency Algorithms Work

### 1. Temporal Eligibility, Early Leavers & Append-Only Ledger (`eligibility.ts`, `reconciliation.ts`)
- **Eligibility Predicate:** A non-fixed expense on `expenseDate` auto-includes members where `joined_at <= expenseDate` and `(left_at === null || expenseDate <= left_at)`. Fixed advance expenses dated before `trip.start_date` match against `trip.start_date` so Day-1 core travelers split pre-booked hotels/tickets fairly without charging Day-4 late joiners.
- **Worked Rajasthan Sandbox Numbers (`clone_rajasthan_demo()`):**
  - **Day 1 (`2026-12-01`) — Jaipur Heritage Hotel Advance (`₹9,000.00`, fixed, paid by Aman):** Split 3 ways across Aman, Riya, Karan (`₹3,000.00` each). **Neha (`joined_at = 2026-12-04`) is excluded (`₹0`).**
  - **Day 2 (`2026-12-02`) — Jaipur Traditional Thali Dinner (`₹2,400.00`, paid by Riya):** Split 3 ways (`₹800.00` each). **Neha excluded (`₹0`).**
  - **Day 4 (`2026-12-04`) — Pushkar Scooter Rental (`₹1,200.00`, paid by Karan):** Split 4 ways including Neha (`₹300.00` each).
  - **Day 7 (`2026-12-07`) — Udaipur Lake Boat & Finale Stay (`₹1,500.00`, paid by Aman):** Karan left Day 6 (`2026-12-06`), so Karan is excluded; Aman, Riya, Neha pay `₹500.00` each.
  - **Final Net Positions:** Aman `+₹5,900` (`10,500 paid - 4,600 consumed`), Riya `-₹2,200` (`2,400 - 4,600`), Karan `-₹2,900` (`1,200 - 4,100`), Neha `-₹800` (`0 - 800`). Total: `+5,900 - 2,200 - 2,900 - 800 = 0`.
- **Immutable Ledger & Dual Histories:** Original `expense_splits` rows are never updated or deleted. Post-hoc member date changes insert zero-sum `delta_minor` rows (`SUM(delta_minor) = 0` per expense, preserving `Admin Override` splits) into `expense_split_adjustments`. The **Balance Time Slider** computes **Effective Financial History** (`expenses <= dayDate` + `settlements paid_at <= dayDate`), while the **Audit Drawer** exposes **Recorded History** adjustment timestamps and reasons.

### 2. Zero-Drift Integer Rounding (`splitter.ts`)
- All amounts parse strictly from decimal strings into integer minor units (`BIGINT` paise/cents)—zero floating-point arithmetic in totals, splits, or balances.
- **Worked `₹100.00 ÷ 3` Example:** `totalMinor = 10000` across `n = 3` participants computes `base = Math.floor(10000 / 3) = 3333` and `remainder = 10000 % 3 = 1` paise. Instead of always charging Member 1 alphabetically, the remainder rotates via `fnv1a32(expenseId) % 3`, producing exact integer shares `{₹33.34, ₹33.33, ₹33.33}` summing strictly to `10000` paise, enforced again in SQL inside `save_expense_with_splits(...)`.

### 3. Bilateral Debt Graph & Exact Subset-Sum Partition DP (`settlement.ts`)
- **4-Step Bilateral Model:** (`1`) Aggregate directed unpaid obligations (`participant -> payer`) per expense including effective adjustments &rarr; (`2`) Sum same-direction edges &rarr; (`3`) Net opposing pairs (`max(0, A->B - B->A)`) &rarr; (`4`) Subtract recorded settlements (`paid_at`). Every member satisfies `incoming - outgoing === netBalance[member]`.
- **Exact Subset-Sum DP (`k <= 16`) vs. Greedy Counterexample:** For `{+11, +8, -8, -6, -5}`, naive largest-first greedy pairs `+11` with `-8` first, requiring **4 transfers**. Bitmask DP over `Float64Array`/`Int16Array`/`Int32Array` finds `K = 2` disjoint zero-sum subgroups (`{+8, -8}` and `{+11, -6, -5}`), guaranteeing the provable minimum `k - K = 5 - 2 = 3` transfers—and collapses cyclic chains like `A -> B -> C -> A` to `0`.

### 4. Conflict-Free Mid-Route Stop Insertion (`fractional.ts` & `001_init.sql`)
- `route_stops.sort_key` uses `text COLLATE "C"` in PostgreSQL paired with lexicographic ASCII base-62 fractional keys in TypeScript, letting `insert_route_stop_atomic(...)` place an intermediate stop between two existing keys in `O(1)` without renumbering neighbors, protected by `version` optimistic locking.

---

## System Architecture

```mermaid
flowchart LR
  subgraph Client["Next.js 16 App Router (React 19 + TypeScript)"]
    UI["Bento Workspace & Tabs<br/>(DM Sans + Plus Jakarta Sans + Tailwind v4)"]
    Engine["Pure Finance Engine<br/>splitter · eligibility · reconciliation · DP"]
    Hook["useTripData Hook<br/>Promise.all Sync · Optimistic Locks · Offline Cache"]
    Map["MapLibre GL + Worker<br/>(public/maplibre-gl-worker.mjs)"]
    UI --> Engine
    UI --> Hook
    UI --> Map
  end

  subgraph Edge["Secured Next.js API Routes (apiGuard.ts)"]
    Guard["Supabase Auth + Trip Membership<br/>Magic-Byte Check + Postgres Rate Limiter"]
    AI["Gemini AI Routes + Directions<br/>(Static & Haversine Fallbacks)"]
    Guard --> AI
  end

  subgraph DB["Supabase (PostgreSQL + Realtime)"]
    Auth["Anonymous Auth & RLS Policies"]
    RPC["Atomic SECURITY DEFINER RPCs<br/>save_expense · insert_stop · reconcile · clone_demo"]
    Tables["15 Tables + Triggers<br/>Immutable Splits · Adjustments · Placeholders · Activity Feed"]
    Auth --> RPC --> Tables
  end

  Hook -->|"JWT + RLS Reads / Atomic RPCs + Realtime"| DB
  UI -->|"Bearer Token + Payload"| Edge
  Guard -->|"check_and_increment_rate_limit()"| DB
```

<details>
<summary><strong>Inspect Full Project Structure</strong></summary>

```text
TripSplit/
├── .github/workflows/ci.yml              # CI: tsc, eslint, vitest, security:check, next build
├── public/
│   ├── manifest.json                     # PWA manifest
│   └── maplibre-gl-worker.mjs            # Same-origin self-contained MapLibre worker
├── supabase/migrations/
│   ├── 001_init.sql                      # 9 core tables, COLLATE "C" index, RLS, core RPCs
│   ├── 002_grants.sql                    # Table/routine privileges for authenticated role
│   ├── 003_security_hardening.sql        # Trigger escalation guard, active-trip locks, RPC-only writes
│   ├── 004_ledger_security_enhancements.sql # 4 ledger/security tables (reconciliation, rate limits, comments), guards & clone_demo
│   ├── 005_join_date_server_authoritative.sql # Server-authoritative join date baseline
│   └── 006_competitive_features_and_hardening.sql # 2 tables (placeholder_members, trip_activity_events), fx_rate_micros, reopen_trip, collision healing & closed-trip lock
├── scripts/
│   ├── capture-screenshots.mjs           # Playwright automated screenshot capture
│   └── security-check.mjs                # Client bundle secret scan, security headers & npm audit gate
├── tests/
│   ├── integration/
│   │   ├── db-security-concurrency.test.ts # Multi-user RLS, rollback, collision & claim race tests
│   │   └── rls-matrix.test.ts            # 6-context × table × RPC automated RLS matrix
│   └── e2e/
│       ├── tripsplit.spec.ts             # Chromium E2E, 2-context sync, 320px/375px overflow tests
│       └── a11y-devices.spec.ts          # Multi-viewport (320px-1440px) & axe-core WCAG 2.1 AA suite
├── src/
│   ├── app/
│   │   ├── globals.css                   # Design tokens, custom scrollbar, reduced-motion, print rules
│   │   ├── icon.svg                      # TripSplit geometric vector favicon
│   │   ├── layout.tsx                    # DM Sans, Plus Jakarta Sans & JetBrains Mono via next/font
│   │   ├── page.tsx                      # Landing bento, 1-click Rajasthan Demo CTA, Create Trip modal
│   │   ├── join/[code]/page.tsx          # Placeholder member claim cards & invite link join flow
│   │   ├── trip/[id]/page.tsx            # Desktop vertical rail, mobile bottom dock + Scan Bill CTA, persona bar, tabs
│   │   ├── auth/callback/route.ts        # Supabase PKCE OAuth callback & safe ?next redirect exchange
│   │   └── api/                          # ai/* (scan-receipt, expense-draft, stop-guide, trip-recap), directions, nearby-landmarks, settlement-email
│   ├── components/
│   │   ├── ui/Primitives.tsx & GoogleLinkButton.tsx # ActionCircleButton, FilterPill, NestedStatTile, MemberAvatar (Intl.Segmenter), GoogleLinkButton
│   │   ├── illustrations/                # TripSplitLogo, TravelersHero, ReceiptLedgerArt, TripModeArt
│   │   ├── OverviewBento.tsx             # 6-card overview dashboard, burn-rate gauge, spend chart/table & AI Copilot
│   │   ├── RouteMap.tsx & RouteTab.tsx   # MapLibre Esri hybrid satellite map, per-stop tooltips, @dnd-kit + keyboard reorder, mid-route insert
│   │   ├── ExpensesTab.tsx & ExpenseDrawer.tsx # Categories, Balance Time Slider, Audit Drawer, Quick Split Presets (+ ExpenseConflictModal.tsx)
│   │   ├── QuickReceiptScanModal.tsx     # 1-tap Scan & Divide bill sheet (Equal Split / By Item + integer proration)
│   │   ├── ActivityFeed.tsx              # Unified Asia/Kolkata live activity timeline tab
│   │   ├── QrInviteModal.tsx             # Scannable QR invite pass + copy/Web Share dialog
│   │   ├── DebtSimplificationGraph.tsx   # Before/After interactive bilateral vs Exact DP SVG graphs
│   │   ├── AnalyticsTab.tsx & UpiSettlementDrawer.tsx # Recharts + table toggles, settlement email, SHA-256 ledger hash, UPI QR, CSV/PDF/WhatsApp exports
│   │   ├── MembersTab.tsx & MembersModal.tsx # Member roster, placeholders, UPI VPA editor, Date Reconciliation modal
│   │   └── StopGuideDrawer.tsx & PlaceAutocomplete.tsx # Centroid-biased Photon search, regional food & landmark city guide drawer
│   ├── hooks/useTripData.ts              # 11-resource parallel hydration, Realtime channels, Presence, offline cache
│   └── lib/
│       ├── finance/                      # types, date, eligibility, expenseForm, splitter, receiptSplit, reconciliation, settlement, conflictMerge, categoryGuess, fx, fractional, haversine, analytics, csv, ledgerHash, settlementEmail, regionalFood, __tests__
│       ├── security/                     # apiGuard.ts, requestGuards.ts, __tests__/adversarial.test.ts
│       ├── unicode.ts & date.ts          # Intl.Segmenter grapheme avatar helper & local ISO date helpers
│       └── ai/staticGuides.ts            # Curated offline destination guides
├── next.config.ts                        # CSP, HSTS, X-Frame-Options, Referrer-Policy, Permissions-Policy
└── LICENSE                               # MIT License
```

</details>

---

## Security, Efficiency, Accessibility & Edge-Case Coverage

<details>
<summary><strong>Security Architecture Details</strong></summary>

- **PostgreSQL RLS & Privilege-Escalation Guards:** Every public table enforces `is_trip_member(trip_id)` / `is_trip_admin(trip_id)`. Direct client `INSERT`/`UPDATE`/`DELETE` on `expenses`, `expense_splits`, `reconciliation_events`, `expense_split_adjustments`, `api_rate_limits`, `placeholder_members`, and `trip_activity_events`, plus self-inserts into `trip_members`, are blocked (`003_security_hardening.sql`, `004_ledger_security_enhancements.sql`, `006_competitive_features_and_hardening.sql`). `BEFORE UPDATE` triggers prevent non-admins from changing `role`, `joined_at`, or `left_at`, enforce `005` + `006` server-authoritative 5-minute clock-skew join checks, harden closed-trip locks across all child tables, and guard against removing the last Admin or hard-deleting members with financial records.
- **Shared-Store Postgres Rate Limiting:** Serverless-safe `check_and_increment_rate_limit(...)` uses row-level locking across concurrent Vercel instances on all 4 AI endpoints (`/api/ai/*`), returning HTTP `429` with `Retry-After`.
- **Upload & Header Hardening:** `/api/ai/scan-receipt` enforces a `4 MB` limit, inspects JPEG/PNG/WebP magic bytes directly in memory, validates structured Zod outputs, and treats AI output as untrusted data. [`next.config.ts`](next.config.ts) enforces `Content-Security-Policy` (without `'unsafe-eval'` in production), `Strict-Transport-Security`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `Permissions-Policy`. CSV exports neutralize leading `=`, `+`, `-`, `@`, `\t`, and `\r` characters (`src/lib/finance/csv.ts`).

</details>

<details>
<summary><strong>Efficiency & Accessibility Architecture Details</strong></summary>

- **Performance & Concurrency:** MapLibre tile/worker processing runs inside a dedicated Web Worker ([`public/maplibre-gl-worker.mjs`](public/maplibre-gl-worker.mjs)); `useTripData.ts` hydrates 11 Supabase resources concurrently via `Promise.all` with `localStorage` offline snapshot caching; `solveMinimalSettlements` uses dense typed-array bitmask DP up to `k <= 16` with bounded operation guards; and stop insertions execute in `O(1)` via `COLLATE "C"` fractional keys.
- **Accessibility & Responsive Design:** Includes a `Skip to content` landmark link, high-contrast `#141416` dark ink on pastel cards (`>= 4.5:1`), `focus-visible:ring-2` outlines, keyboard **Move Up / Move Down** stop reordering alongside drag-and-drop, `Esc`-closable `role="dialog"` `aria-modal="true"` drawers, **Show as Table** toggles on all data charts, SVG `aria-label` descriptions, `@media (prefers-reduced-motion: reduce)` CSS rules, and overflow-free layouts down to `320px`.

</details>

### Section 5 Edge-Case Coverage Matrix

| # | Scenario | Implemented Behaviour | Verified File / Test |
| :-: | :--- | :--- | :--- |
| **1** | **Person joins mid-trip** | Member excluded from bills before `joined_at` (including pre-trip advances). | `eligibility.ts` &rarr; [`finance.test.ts`](src/lib/finance/__tests__/finance.test.ts#L33), `tripsplit.spec.ts` |
| **2** | **Person leaves early** | Member excluded from bills dated after `left_at` (`Left YYYY-MM-DD`). | `eligibility.ts` &rarr; [`finance.test.ts`](src/lib/finance/__tests__/finance.test.ts#L138), Rajasthan Demo |
| **3** | **Partial subset split** | Only selected participants receive splits; non-participants stay at `₹0`. | `splitter.ts` &rarr; [`finance.test.ts`](src/lib/finance/__tests__/finance.test.ts#L161) |
| **4** | **Payer included in split** | `net = paid - consumed` nets out the payer's own share automatically. | `settlement.ts` &rarr; [`finance.test.ts`](src/lib/finance/__tests__/finance.test.ts#L161) |
| **5** | **Uneven rounding (`₹100 / 3`)** | Integer minor units + FNV-1a remainder rotation sum strictly to `10000` paise. | `splitter.ts` &rarr; [`finance.test.ts`](src/lib/finance/__tests__/finance.test.ts#L203), `save_expense_with_splits` |
| **6** | **Circular debts (`A->B->C->A`)** | Highlighted in bilateral graph & collapsed to minimum transfers via Exact DP. | `settlement.ts` &rarr; [`finance.test.ts`](src/lib/finance/__tests__/finance.test.ts#L252), `DebtSimplificationGraph.tsx` |
| **7** | **Concurrent editing** | Atomic PostgreSQL RPCs + `version` optimistic locks reject stale writes cleanly. | `001_init.sql` &rarr; [`db-security-concurrency.test.ts`](tests/integration/db-security-concurrency.test.ts#L249) |
| **8** | **Mid-route stop insertion** | `COLLATE "C"` fractional index + atomic RPC rewire adjacent route legs live. | `fractional.ts` &rarr; [`finance.test.ts`](src/lib/finance/__tests__/finance.test.ts#L359), `tripsplit.spec.ts` |
| **9** | **Travel mode changed** | Updates leg mode, boarding-buffered ETA, map polyline & syncs via Realtime. | `haversine.ts` &rarr; `useTripData.ts`, `tripsplit.spec.ts` |

---

## Testing, Verification & CI

Every pull request and push to `main` triggers [`.github/workflows/ci.yml`](.github/workflows/ci.yml) (`npx tsc --noEmit`, `npm run lint`, `npm test`, `npm run build`, `npm run security:check`).

| Command | Verified Scope & Coverage |
| :--- | :--- |
| `npx tsc --noEmit` | Full strict TypeScript static typecheck across `src/` & tests |
| `npm run lint` | ESLint (`eslint-config-next`) with zero errors and zero warnings |
| `npm test` | **93 Vitest tests** across 12 files: unit, strict date, expense form helpers, receipt minor-unit parsing/proration, FX micros, 3-way conflict merge, SHA-256 ledger hash, category guess, settlement email, adversarial API/finance fuzzing & **2,500+** property trials |
| `npm run security:check` | Scans `.next/static` client bundles and `NEXT_PUBLIC_*` vars for secret leaks, verifies CSP/HSTS/XFO headers in `next.config.ts`, and runs `npm audit --audit-level=high` |
| `npm run test:integration` | Live PostgreSQL RLS matrix (6 contexts across public tables & RPCs), privilege-escalation blocks, atomic RPC rollbacks, rate limits & `Promise.all` stop/expense/claim concurrency races (requires `.env.local`) |
| `npm run test:e2e` | Playwright E2E + `@axe-core/playwright` WCAG 2.1 AA audits across `320px`, `375px`, `768px`, and `1440px` viewports |
| `npm run build` | Production Next.js 16 Turbopack build across all static & API routes |
| `npm run screenshots` | Captures desktop & mobile screenshots into [`docs/screenshots/`](docs/screenshots) |

---

## Local Setup, Environment Variables & Open-Source Stack

### 1. Local Setup
1. **Install dependencies:**
   ```bash
   npm install
   ```
2. **Create `.env.local`** in the project root with your Supabase project credentials (and optional AI/routing keys).
3. **Provision Supabase PostgreSQL migrations in exact order** via the Supabase SQL Editor:
   - `supabase/migrations/001_init.sql`
   - `supabase/migrations/002_grants.sql`
   - `supabase/migrations/003_security_hardening.sql`
   - `supabase/migrations/004_ledger_security_enhancements.sql`
   - `supabase/migrations/005_join_date_server_authoritative.sql`
   - `supabase/migrations/006_competitive_features_and_hardening.sql`
4. **Enable Anonymous Sign-Ins** (and optional **Google OAuth + Allow manual linking** with `/auth/callback` redirect URL) in Supabase Dashboard (**Authentication &rarr; Sign In / Providers**).
5. **Run the development server:**
   ```bash
   npm run dev
   ```

### 2. Environment Variables

| Variable | Required | Purpose | Fallback When Omitted |
| :--- | :---: | :--- | :--- |
| `NEXT_PUBLIC_SUPABASE_URL` | Yes | Supabase project API URL | Demo/DB disabled; setup notice shown |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Yes | Supabase publishable client key | Demo/DB disabled; setup notice shown |
| `GEMINI_API_KEY` | No | Server-side AI Stop Guides, Receipt OCR, NL Expense Draft & Trip Recap | Deterministic regex parser, curated offline Indian guides & recap templates |
| `OPENROUTESERVICE_API_KEY` | No | Server-side road/transit polylines & distance matrix | Haversine distance + travel-mode speed & boarding buffers |
| `RESEND_API_KEY` | No | Server-side settlement email delivery (`/api/settlement-email`) | Graceful prefilled `mailto:` fallback link |
| `RESEND_FROM` | No | Custom sender address for Resend emails | Defaults to `TripSplit <onboarding@resend.dev>` |

### 3. Declared Open-Source Libraries (from `package.json`)

| Category | Packages & Versions |
| :--- | :--- |
| **Framework & UI** | `next` (`16.5.1`), `react` (`19.3.1`), `react-dom` (`19.3.1`), `typescript` (`^5`), `tailwindcss` (`4.3.3`), `lucide-react` (`^1.89.0`), `clsx` (`^2.1.1`), `tailwind-merge` (`^3.7.3`) |
| **Backend & Validation** | `@supabase/supabase-js` (`^2.120.0`), `@supabase/ssr` (`^0.12.7`), `zod` (`^4.6.7`) |
| **Maps, Charts & Drag-Drop** | `maplibre-gl` (`^6.21.0`), `recharts` (`^3.11.3`), `@dnd-kit/core` (`^6.3.1`), `@dnd-kit/sortable` (`^10.0.0`), `@dnd-kit/utilities` (`^3.2.2`), `qrcode` (`^1.5.4`) |
| **AI SDK (Non-Financial Only)** | `@google/genai` (`^3.8.0`) |
| **Testing & Tooling** | `vitest` (`^5.1.2`), `@playwright/test` (`^1.65.2`), `@axe-core/playwright` (`^4.14.1`), `eslint` (`^10`), `eslint-config-next` (`16.5.1`), `@tailwindcss/turbopack` (`4.3.3`), `@types/node` (`^24.19.4`), `@types/qrcode` (`^1.5.6`), `@types/react` (`^19`), `@types/react-dom` (`^19`) |
| **Fonts (via `next/font/google`)** | `DM Sans` (`--font-display`), `Plus Jakarta Sans` (`--font-body`), `JetBrains Mono` (`--font-mono` for code/formulas) |

---

Released under the [MIT License](LICENSE).
