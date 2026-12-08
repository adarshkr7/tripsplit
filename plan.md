# TripSplit — Hackathon Winning Playbook & Implementation Plan

> **Goal:** Ship a live, mobile-first collaborative web application that delivers all 4 core pillars—**multi-stop route planning**, **mid-trip member collaboration**, **temporal expense tracking**, and **deterministic minimized settlement**—while passing every hidden Section 5 edge-case test without losing data or miscalculating a single paisa.

**Competition & Time Constraints:**
- **Solo Build:** Section 10 strictly mandates a solo build and declaration of all open-source libraries / boilerplate used.
- **Deadline Window:** Kick-off was 7 Dec 09:00 IST; submission deadline is **8 Dec 18:00 IST**. Because we are inside the final ~3.5–4 hour sprint window on 8 Dec, **Track A (5-Step Critical-Path Sprint)** is our primary execution roadmap (with **Track B** retained for reference).
- **Zero-Cost Stack:** Next.js (App Router, TypeScript) + Tailwind CSS + `shadcn/ui` + Recharts + Supabase (PostgreSQL, Realtime, Anonymous Auth) + MapLibre GL JS (OpenFreeMap + Photon) + Vercel Hobby.

---

## 1. Problem Statement Audit & Hidden Evaluation Risks

### Core Scope, Rules & Compliance Non-Negotiables

| Evaluation Dimension | Mandatory Requirement (Base Score) | Common Disqualification / Penalty Trap | Winning Engineering Standard |
| :--- | :--- | :--- | :--- |
| **Competition & AI Rules** | Solo build; deterministic expense & settlement code; no committed API keys; `.env.example` provided. | Letting an LLM compute splits or balances (explicitly forbidden in Section 7) or committing `.env` secrets. | 100% deterministic integer (minor-unit) math in pure TypeScript; LLM strictly isolated to cached travel tips or editable form drafts. |
| **Access & Roles** | Create trip with name, origin, destination, dates, and base currency; shareable link or join code; Trip Admin vs. Member roles; join and exit timestamps. | Putting an email-verification wall in front of evaluators, or failing to enforce Admin vs. Member rules in the database. | Frictionless join links via Supabase Anonymous Auth + PostgreSQL Row-Level Security (RLS) + a one-click pre-filled demo sandbox. |
| **Multi-Stop Routes** | Origin, destination, unlimited intermediate stops; add, edit, remove, and reorder anytime; per-leg travel mode (minimum 6 modes: `car`, `bus`, `train`, `flight`, `bike`, `walking`). | Storing stop positions as sequential integers (`1, 2, 3`), triggering multi-row renumbering races when inserting a stop mid-route. | Lexicographic fractional indexing with PostgreSQL `COLLATE "C"` so inserting Ajmer between Jaipur and Pushkar writes one conflict-free row. |
| **Temporal Expenses** | Title, amount, 6 categories (`stay`, `food`, `transport`, `activities`, `shopping`, `other`), date, payer, participants; Equal & Exact splits; upfront fixed costs; late-joiner/early-leaver exclusion; exact rounding. | Using JavaScript floating-point math (`100 / 3 = 33.3333...`) that drops ₹0.01 on totals, or auto-charging late joiners for earlier days. | Store integer paise/cents (`BIGINT`), assert `sum(shares) === total`, and auto-filter participants by `[joined_at, left_at]` with explicit Admin override badges. |
| **Analysis & Settlement** | Live running balances; closed-trip view showing total & per-person spend, category charts, day-wise trend, paid vs. consumed, and minimized settlement. | Using a basic greedy matcher that leaves avoidable transfers on multi-creditor trips, or failing to collapse circular debts. | Exact Subset-Sum Partition DP (provably minimal transfers for groups up to `N <= 15` active members) with automatic greedy fallback for larger groups. |
| **Deployment & Docs** | Live public URL; GitHub repo with `README.md` documenting overview, features, stack, setup, env vars, late-joiner/settlement logic, extra features, and screenshots. | Dead deployment links, or shipping extra features omitted from the README (not scored). | Live Vercel Hobby deployment + explicit README feature matrix + live QA verification against all 9 Section 5 edge cases. |

### Reference Financial Math & Invariants (Rajasthan Trip Baseline)

- **Baseline Scenario (Section 9):** Days 1–6 (`Delhi → Jaipur → Pushkar → Udaipur`, inserting `Ajmer` between Jaipur and Pushkar on Day 3; `Aman`, `Riya`, `Karan` start Day 1; `Neha` joins Day 4):
  - Upfront Jaipur hotel: **₹9,000** paid by Aman, split 3 ways (₹3,000 each).
  - Day 2 Jaipur dinner: **₹2,400** paid by Riya, split 3 ways (₹800 each).
  - Day 4 scooter rental: **₹1,200** paid by Karan, split 4 ways including late-joiner Neha (₹300 each).
  - **Total Spend:** ₹12,600.00 → **Aman** `+₹4,900.00`, **Riya** `-₹1,700.00`, **Karan** `-₹2,900.00`, **Neha** `-₹300.00` → settled in **3 transfers** directly to Aman.
- **Invariant 1 — Zero-Drift Rounding Without Alphabetical Bias:**
  - Splitting ₹100.00 across 3 people in integer paise (`10000 / 3 = 3333` rem `1`) preserves exact totals. To avoid alphabetical penny skew across repeated splits, compute a deterministic **FNV-1a integer hash** of `expense_id` to rotate the starting index for the `+1` remainder distribution.
- **Invariant 2 — Immutable Temporal Split Snapshots:**
  - Store explicit `expense_splits` rows rather than recomputing historical splits on member change.
  - Default eligibility: `member.joined_at <= expense.date && (!member.left_at || member.left_at >= expense.date)`.
  - Upfront fixed costs (`is_fixed_cost = true`) select all committed non-exited members (`!member.left_at || member.left_at >= expense.date`), while Admins retain per-expense override checkboxes clearly badged `"Joined later"` or `"Left earlier"`.

---

## 2. Winning Extra Features (Quality Over Quantity)

### Tier 1: The 6 Highest-ROI Differentiators (Core Win Set)

1. **One-Click Rajasthan Demo Sandbox + Persona Switcher**
   - *Mechanism:* Clone a seeded Rajasthan demo trip into an isolated session copy per evaluator so concurrent judges never overwrite each other, paired with a Demo Persona Switcher banner (`Aman [Admin]`, `Riya`, `Karan [Early Leaver]`, `Neha [Day-4 Late Joiner]`) visible only in demo mode.
   - *Fallback:* Read-only demo snapshot if database cloning hits a transient error.

2. **Interactive Multi-Stop Route Map + Mode-Coded Legs & ETAs**
   - *Mechanism:* MapLibre GL JS + OpenFreeMap vector tiles (`tiles.openfreemap.org/styles/liberty`, keyless) + Photon typo-tolerant stop autocomplete (keyless, CORS-enabled) + OpenRouteService `/directions` cached per leg in Postgres. Distinct leg styling per mode (dashed indigo for train, solid blue for cab, amber for bus, curved arc for flight).
   - *Fallback:* Deterministic Haversine distance × mode detour factor ÷ average mode speed keeps polylines and ETAs working offline.

3. **Exact Minimum-Transaction DP + "Debt Simplification Proof" Panel**
   - *Mechanism:* Pure TypeScript bitmask DP over zero-sum masks (`N <= 15`, sub-20 ms interactive latency) guaranteeing the provable minimum `N - K` transfers, paired with a *"Before vs. After Simplification"* card collapsing pairwise debts and `A→B→C→A` cycles.
   - *Fallback:* Seamless switch to sorted largest-first greedy when `N > 15` or if an operation budget guard triggers.

4. **India-Ready Triple-Mode UPI Settlement & Payment Confirmation**
   - *Mechanism:* Every settlement row opens a Triple-Mode UPI Settlement Drawer:
     1. **Dynamic Scannable UPI QR** (`upi://pay?pa=...&pn=...&am=...&cu=INR&tn=...`) with a *"Save QR to Gallery"* button (avoids browser `upi://` intent blocks on GPay/PhonePe/Paytm).
     2. **One-Tap Copy VPA + Exact Amount** guided fallback with a note that UPI apps show the bank-verified CBS legal name.
     3. **Mobile Deep-Link Handoff + "Mark as Settled"** logging an optional UTR/note into `settlements` to update live balances in real time.
   - *Fallback:* If a payee has no saved UPI ID, prompt to add one while keeping manual *"Mark as Paid (Cash/Bank)"* active.

5. **True Real-Time Collaboration + Live Presence + Conflict-Free Reordering**
   - *Mechanism:* Supabase Realtime Postgres Changes + Presence channels (live online member avatars), jittered fractional indexing (`COLLATE "C"`) for single-row drag-and-drop reordering (`@dnd-kit`), and integer `version` optimistic locking.
   - *Fallback:* Manual refresh fallback plus optimistic-UI rollback with a non-destructive toast (*"Route updated by Riya — synced latest version"*) on concurrent conflicts.

6. **Cached AI Stop Guide & Natural-Language Expense Draft**
   - *Mechanism:* Server-side Next.js Route Handler using `@google/genai` with `gemini-3.5-flash-lite` (or non-deprecated `gemini-2.5-flash-lite`) and Zod-validated JSON Schema Structured Outputs. Cache stop guides in `stop_ai_guides` per normalized city key; never send PII/UPI IDs. Natural-language expense text (*"Riya paid 2400 for Jaipur dinner"*) fills an editable draft form whose submission still invokes the deterministic split engine.
   - *Fallback:* Pre-bundled static JSON travel tips for popular Indian stops (`Delhi`, `Jaipur`, `Ajmer`, `Pushkar`, `Udaipur`, `Goa`, `Manali`) + standard manual form if Gemini returns `429` or no key is configured.

### Tier 2: High-Polish Bonus Features (Add Only After Tier 1 Is Deployed)
- **Multi-Currency Expenses With Locked FX Snapshots:** Fetch reference rates via keyless Frankfurter API (`https://api.frankfurter.dev/v2/rate/{from}/{base}`) and lock `original_amount_minor`, `original_currency`, `fx_rate`, and `amount_base_minor` on the expense row.
- **WhatsApp Settlement Card & Printable PDF/CSV Export:** One-tap *"Copy WhatsApp Summary"*, browser `@media print` styling, and client-side CSV export.
- **Weighted Shares / Percentage Splits & Stop-Linked Cost Breakdown:** Deterministic integer logic with FNV-1a remainder rotation + optional `stop_id` tagging for a *"Cost per Stop"* chart.
- **Trip Budget Burn Gauge & Live Activity Feed:** Optional `budget_minor` progress indicator + `trip_activities` collaborative milestone stream.

### Anti-Patterns to Strictly Avoid
- **Never** use an LLM to calculate splits, totals, or settlements.
- **Never** gate trip access behind mandatory email verification.
- **Never** depend on paid/keyed Google Maps Platform or Mapbox keys.
- **Never** spend hours on camera receipt OCR before Tier 1 is bulletproof.
- **Never** hard-code shut-down Gemini model IDs (`gemini-3.1-flash-lite-preview` or `gemini-2.0-flash-lite`).

---

## 3. Technical Architecture & Database Schema

### Recommended Free-Tier Stack

| Layer | Recommended Choice | Verified Allowance / Notes |
| :--- | :--- | :--- |
| **Frontend & API** | Next.js (App Router) + TypeScript + Tailwind CSS + `shadcn/ui` + Recharts | Deployed on Vercel Hobby; zero-config CI/CD from GitHub. |
| **Database, Auth & Realtime** | Supabase (PostgreSQL + Realtime + Anonymous Auth) | 200 concurrent Realtime connections, 500 MB DB, full SQL constraints + RLS. |
| **Interactive Map & Geocoding** | MapLibre GL JS + OpenFreeMap + Photon (`photon.komoot.io`) | Completely keyless, open-source, CORS-enabled. |
| **Routing & Distance** | OpenRouteService (cached in Postgres) + Haversine Fallback | 2,000 free `/directions` req/day; 100% uptime Haversine fallback. |
| **Multi-Currency FX (Tier 2)** | Frankfurter API (`api.frankfurter.dev/v2`) | Keyless, MIT open-source, 219 currencies. |
| **AI Suggestions (Optional)** | `@google/genai` + `gemini-3.5-flash-lite` (DB-cached) | Isolated server-side; static JSON fallback when unkeyed or rate-limited. |

### Relational Database Schema, Concurrency & RLS Guards

Core tables:
1. `trips` (`id`, `name`, `origin`, `destination`, `start_date`, `end_date`, `base_currency`, `join_code`, `status`, `budget_minor`, `is_demo`, `version`, `created_by`) — optimistic locking via `version`; public code join via `SECURITY DEFINER` RPC `join_trip_by_code(...)`.
2. `trip_members` (`id`, `trip_id`, `user_id`, `display_name`, `role`, `upi_id`, `joined_at`, `left_at`, `status`) — `UNIQUE (trip_id, user_id)`, `CHECK (left_at IS NULL OR left_at >= joined_at)`.
3. `route_stops` (`id`, `trip_id`, `name`, `lat`, `lng`, `sort_key text COLLATE "C" NOT NULL`, `arrival_at`, `departure_at`, `stay_duration_mins`, `notes`, `version`) — `INDEX (trip_id, sort_key COLLATE "C", id)`.
4. `route_legs` (`id`, `trip_id`, `from_stop_id`, `to_stop_id`, `travel_mode`, `distance_km`, `duration_mins`, `polyline_geojson`, `version`) — atomic stop-insertion RPC updates `(A→B)` into `(A→M)` and `(M→B)` in one transaction.
5. `expenses` (`id`, `trip_id`, `stop_id`, `title`, `category`, `expense_date`, `paid_by_member_id`, `split_type`, `is_fixed_cost`, `amount_minor BIGINT`, `original_currency`, `original_amount_minor`, `fx_rate`, `version`, `created_at`) — `CHECK (amount_minor > 0)`; locked when `trips.status = 'closed'`.
6. `expense_splits` (`id`, `expense_id`, `member_id`, `share_minor BIGINT`, `override_reason`) — written atomically inside `save_expense_with_splits(...)` enforcing `SUM(share_minor) = amount_minor`.
7. `settlements` (`id`, `trip_id`, `from_member_id`, `to_member_id`, `amount_minor`, `status`, `payment_method`, `reference_note`, `paid_at`).
8. `stop_ai_guides` (`city_key PK`, `guide_json`, `model_used`, `created_at`) + `trip_activities` (`id`, `trip_id`, `actor_member_id`, `action_type`, `summary`, `created_at`).

**Critical RLS & Collation Guards:**
```sql
CREATE TABLE public.route_stops (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  name text NOT NULL,
  lat double precision,
  lng double precision,
  sort_key text COLLATE "C" NOT NULL,
  arrival_at timestamptz,
  departure_at timestamptz,
  stay_duration_mins integer,
  notes text,
  version integer NOT NULL DEFAULT 1
);

CREATE INDEX idx_route_stops_order
  ON public.route_stops (trip_id, sort_key COLLATE "C", id);

ALTER TABLE public.route_stops ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.is_trip_member(target_trip uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.trip_members
    WHERE trip_id = target_trip AND user_id = (SELECT auth.uid())
  );
$$;
```
> Verify before launch via `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND NOT rowsecurity;` and confirm zero `sb_secret_`, `service_role`, or `GEMINI_API_KEY` leaks in git or client bundles.

### Deterministic Core Engine (`src/lib/finance/`)
- `eligibility.ts`: Computes active roster for `expenseDate` & `isFixedCost`; puts excluded members into an Admin-overridable collapsed section with `"Joined Day X"` / `"Left Day Y"` badges.
- `splitter.ts`: Decimal-string parsing to integer minor units; Equal split with `fnv1a32(expenseId) % n` remainder rotation; Exact split strict sum validation; Shares/Percentage extensions.
- `settlement.ts`: Computes `net[m] = paid[m] - consumed[m]` (self-pay cancels automatically, circular debts collapse at net aggregation). Runs Exact Subset-Sum Partition DP for `k <= 15` non-zero balances and sorted largest-first greedy fallback for `k > 15`.

---

## 4. 5-Step Critical-Path Execution Plan (Track A: Today's 14:00–18:00 IST Sprint)

> Enforce hard milestone cut-lines: get the core deployed by Step 3/4 before polishing secondary visuals.

### Step 1: Scaffold, DB Migration & Deterministic Finance Tests (~45 min | 14:00–14:45 IST)
- Initialize Next.js (App Router, TypeScript) + Tailwind CSS + `shadcn/ui` + `vitest` + Supabase project.
- Apply SQL migration for the core tables (`trips`, `trip_members`, `route_stops` with `COLLATE "C"`, `route_legs`, `expenses`, `expense_splits`, `settlements`, `stop_ai_guides`, `trip_activities`) plus scoped RLS policies and `join_trip_by_code` / `save_expense_with_splits` / atomic mid-route insert RPCs.
- Enable Supabase Anonymous Auth.
- Implement `src/lib/finance/` (`eligibility.ts`, `splitter.ts`, `settlement.ts`) and pass `vitest` unit tests covering all 9 Section 5 edge cases and the Rajasthan Trip baseline.
- Create `.env.example`, push to GitHub, and connect Vercel Hobby for continuous live preview deployments.

### Step 2: Trip Access, Roles & Real-Time Multi-Stop Route + Map (~60 min | 14:45–15:45 IST)
- Build **Create Trip** form (name, origin, destination, dates, base currency, optional budget) and `/join/[code]` one-tap onboarding (display name + optional UPI ID via Anonymous Auth).
- Build **Member Management & Role Controls**: Trip Admin can mark a member as Left with exit date, toggle Admin overrides, and close/reopen the trip.
- Build **Route Tab**: add, edit, remove, drag-and-drop reorder (`@dnd-kit`), and **insert a stop directly between two existing stops** using jittered lexicographic fractional indexing (`COLLATE "C"`), plus all 6 per-leg travel modes (`car`, `bus`, `train`, `flight`, `bike`, `walking`), arrival/departure times, duration, and notes.
- Embed **MapLibre GL JS + OpenFreeMap** (`liberty` style) + **Photon** stop autocomplete + mode-coded leg polylines + cached OpenRouteService / Haversine distance & ETA pills.

### Step 3: Few-Tap Expense Drawer, Live Balances & Real-Time Sync (~55 min | 15:45–16:40 IST)
- Build mobile-first **Expense Drawer** supporting Equal & Exact splits (plus Shares/Percentage if on pace), 6 categories, fixed-cost toggle, automatic `[joined_at, left_at]` participant filtering, `"Joined later"` / `"Left earlier"` Admin override badges, and live rounding/reconciliation preview.
- Wire **Supabase Realtime** Postgres Changes + Presence channels across `route_stops`, `route_legs`, `expenses`, `expense_splits`, `trip_members`, and `settlements` with optimistic-UI rollback / version-conflict toast on simultaneous edits.
- Display **Live Running Net Balances** cards (with expandable audit breakdown) in the persistent trip header.

### Step 4: End-of-Trip Analytics, Exact DP Proof & Triple-Mode UPI (~40 min | 16:40–17:20 IST)
- Build **Close Trip** workflow & **Analytics Tab**: Total/per-person spend KPI cards + 3 Recharts visualizations (Category-wise breakdown, Day-wise spending trend, Paid vs. Consumed comparison).
- Render the **"Before vs. After Simplification" Proof Panel** + Exact Subset-Sum DP minimized transfer cards.
- Build the **Triple-Mode UPI Settlement Drawer** (Dynamic Scannable QR + Save QR, One-Tap Copy VPA + Exact Amount + CBS verification note, Deep-link handoff + *"Mark as Settled"* persistence) and **Copy WhatsApp Summary** + Print/CSV export.
- **Hard Cut-Line (17:10 IST):** Wire live cached Gemini AI Stop Guide (`gemini-3.5-flash-lite` / `gemini-2.5-flash-lite`) + NL expense draft only if ahead of 17:10; otherwise activate pre-bundled static Indian stop tips.

### Step 5: Rajasthan Demo Sandbox, Live QA & Submission (~40 min | 17:20–18:00 IST)
- Seed the cloneable **One-Click Rajasthan Demo** + **Persona Switcher** directly on the landing page.
- Execute the **9-Row Section 5 Pre-Submission QA Matrix** live on the deployed Vercel URL across two browser windows and a 375px mobile viewport.
- Finalize `README.md` (overview, live URL, stack & open-source declarations, setup, env vars, late-joiner/rounding/Exact DP explanation, explicit extra-features list, screenshots) and verify `.env.example` + zero leaked secrets in git history.
- Record an optional 90–120s demo video if time permits and submit by **17:50 IST** (10-minute safety buffer).

---

## Appendix A: Track B (Full 1-Day Architecture Sprint Reference)

If executing across a full 1-day window instead of the 4-hour sprint:
- **Phase 1 (2.5 hrs):** Architecture, Full Schema, RLS, `src/lib/finance/` (Equal, Exact, Shares, Percentages + Exact DP) & `vitest` suite + Vercel deploy.
- **Phase 2 (2.5 hrs):** Auth (Anonymous + Google/Email), Create/Join, Member Drawer, Realtime + Presence + `trip_activities` Feed.
- **Phase 3 (3.5 hrs):** Stop Timeline (`@dnd-kit` TouchSensor + inline `+ Insert stop here`), Photon, MapLibre + OpenFreeMap, cached ORS + Haversine.
- **Phase 4 (3.5 hrs):** Few-tap Expense sheet, Fixed-cost toggle, `[joined_at, left_at]` gating, Frankfurter v2 Multi-Currency FX, Stop tagging, Budget Burn Gauge, Conflict UI.
- **Phase 5 (3.5 hrs):** Close Trip + Recharts (Category, Day-wise, Paid vs. Consumed, Cost-per-Stop), Exact DP Proof, Triple-Mode UPI, WhatsApp/PDF/CSV, Cached Gemini Stop Guide + NL Draft.
- **Phase 6 (2.5 hrs):** Rajasthan Demo Sandbox + Persona Switcher, 375px Mobile QA, 9 Section 5 live tests, `README.md`, optional 2-min demo video.

---

## Appendix B: Pre-Submission QA Matrix (Section 5 Live Verification)

| # | Hidden-Test Scenario | Live Browser Test Procedure | Pass Condition |
| :-: | :--- | :--- | :--- |
| **1** | **Person joins mid-trip** | Join as Neha with Day 4 join date; check Day 1 hotel (₹9,000) & Day 2 dinner (₹2,400), then add Day 4 scooter (₹1,200). | Neha's balance is ₹0 prior to Day 4; Day 4 auto-checks all 4; Neha owes ₹300. Admin can still override Neha onto Day 2. |
| **2** | **Person leaves early** | Admin marks Karan Left on Day 4; open New Expense dated Day 5. | Karan is auto-unchecked with `"Left Day 4"` badge; Day 5 expense does not alter Karan's balance. |
| **3** | **Partial subset split** | Add Day 5 Camel Safari (₹1,000) paid by Neha, split only between Aman and Neha. | Only Aman (-₹500) and Neha (+₹500) change; Riya and Karan stay unchanged. |
| **4** | **Payer in split** | Aman pays ₹1,000 split equally between Aman and Riya. | Net balances: Aman `+₹500`, Riya `-₹500`; settlement shows `Riya → Aman ₹500`, never `Aman → Aman`. |
| **5** | **Uneven rounding (`₹100 / 3`)** | Add ₹100.00 Snacks split equally among 3 members. | Stored shares sum strictly to `₹100.00` (`₹33.34`, `₹33.33`, `₹33.33`); sum of all net balances `=== ₹0.00`. |
| **6** | **Circular debts (`A→B→C→A`)** | Log `B` pays ₹500 for `A`, `C` pays ₹500 for `B`, `A` pays ₹300 for `C` (plus a pure ₹500 cycle). | Pure cycle yields 0 transfers; asymmetric cycle collapses 3 debts into 1 transfer (`A → C ₹200`). |
| **7** | **Concurrent editing** | Open Trip in two windows; add two expenses at once and edit the same stop's notes concurrently. | Both expenses persist cleanly; conflicting stop edit triggers version-mismatch toast and syncs latest state. |
| **8** | **Mid-route stop insertion** | Insert `"Ajmer"` between `"Jaipur"` and `"Pushkar"` in Window 1; inspect Window 2 and reload both. | Route reads `Delhi → Jaipur → Ajmer → Pushkar → Udaipur` identically in both windows, on the map, and after reload. |
| **9** | **Travel mode change** | Change `Jaipur → Ajmer` from cab to train; inspect Window 2 and reload. | Updated train badge, polyline style, and recalculated ETA persist across reload and sync live. |
