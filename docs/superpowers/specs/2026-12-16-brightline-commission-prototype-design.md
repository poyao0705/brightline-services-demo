# Brightline Services Sales Commission Prototype — Design Spec

**Date:** 2026-12-16
**Target Repo:** `/Users/poyaohuang/dev/side-project/brightline-services-demo`
**Purpose:** Clickable, database-backed demo prototype for the WIITY AI challenge (15-minute live presentation to Lee & Michael on Brightline Services' monthly sales commission process).

---

## 1. Intent & Why

Brightline Services has 6 sales reps and spends ~3 days every month reconciling commissions across HubSpot, Xero, Ops' cancellation spreadsheet, static target tables, and Mark's ad-hoc Slack split overrides. Reps dispute their pay almost every month because they receive a lump-sum Xero Payroll number with no itemised breakdown.

This prototype proves the deterministic backbone of the proposed solution (no AI/LLM features in this scope):
1. **Replace fragile Excel VLOOKUPs and manual rollovers** with a local SQLite ledger, canonical `staff_id` identity mapping, effective-dated targets, and a versioned `config/policy.yaml`.
2. **Surface messy real-world data safely** via an Exception Queue with a Blocker Gate so Karen can inspect, fix, and recalculate in seconds without silent over/underpayments.
3. **Close the approval & dispute loop** with a role-switched dashboard for **Karen (Finance)**, **Mark (Sales Director)**, and **Sales Reps** (itemised statement backed by `COMMISSION_CALC_LOG`) plus Xero Payroll CSV export.

### Goals
- End-to-end clickable November 2026 demo seeded with Brightline's exact challenge dataset (27 HubSpot rows, 6 reps, effective-dated targets, 1 Oct rollover, 1 Ops 90-day cancellation, 1 Slack 60/40 split note).
- Deterministic, integer-cent commission calculation engine driven by `config/policy.yaml` (`FY27-v1`) and verified with Vitest TDD unit + integration tests.
- Clean Exception Queue + Blocker Gate UX demonstrating how missing/ambiguous data is quarantined, fixed with an audit trail, and recalculated live.
- Full approval state machine (`DRAFT` → `PENDING_MARK` → `APPROVED` → `PAID`, plus Mark's `Request Update` bounce-back to `DRAFT`).
- One-click **Reset Demo** so the presenter can rehearse and reset cleanly before the interview.

### Non-Goals
- No live HubSpot, Xero, Google Sheets, or Slack API integrations (static files in `mock_data/` simulate monthly sync).
- No real authentication/SSO (top-bar role switcher for Karen, Mark, and Sales Rep).
- No AI Q&A bot, Slack policy-proposal bot, or analytics bot (explicitly out of scope for this prototype; `config/policy.yaml` and `COMMISSION_CALC_LOG` are structured so those can plug in later).
- No multi-month historical runs beyond November 2026 (`RUN-2026-11`), though `BL-1029` (Oct rollover) and `BL-0987` (Sep close / Nov cancel) are represented cleanly.

### Anti-Goals (What Would Make This Fail)
- Crashing on dirty input (missing Deal ID, missing Owner, `" 14,500 "` string, `Sam Lee` / `Lee, Sam` aliases).
- Allowing Karen to submit a run to Mark while a hard Blocker (unassigned paid deal or missing Deal ID) is still unresolved.
- Floating-point rounding drift in currency math or opaque rep totals that don't visibly reconcile line-by-line.

---

## 2. Approaches Considered

| Approach | Summary | Trade-offs | Decision |
|---|---|---|---|
| **Approach 1: Pure Domain Engine + Thin Next.js API Routes + SQLite/Drizzle** | Pure TS modules in `src/domain/` (ingestion, policy loader, calculator, Xero export) with zero DB/framework imports; local SQLite via `better-sqlite3` + Drizzle ORM; thin `/api/*` REST route handlers; single Tailwind dashboard. | Slightly more route boilerplate than Server Actions, but mirrors Brightline's target architecture endpoints cleanly, enables fast pure unit tests + `:memory:` SQLite integration tests, and makes API payloads inspectable in Q&A. | **Selected (User confirmed)** |
| **Approach 2: Pure Domain Engine + Next.js Server Actions** | Same pure `src/domain/` and SQLite/Drizzle layer, but UI mutates directly through Server Actions instead of `/api/*` endpoints. | Less fetch boilerplate, but obscures the REST/backend boundary shown in the architecture diagram and makes API contract testing less direct. | Rejected |

**Exception Handling Approach Selected (User confirmed — Option A):**
Exception Queue + Blocker Gate using a lightweight `RUN_EXCEPTIONS` table alongside the 6 ERD tables, rather than inserting synthetic IDs/null owners directly into `DEALS` (Option B) or making the UI read-only and forcing upstream CSV edits (Option C).

---

## 3. Architecture & Data Model

### 3.1 Tech Stack
- **Framework:** Next.js (App Router, TypeScript)
- **Database & ORM:** SQLite (`better-sqlite3`, local file `data/brightline.db`, `:memory:` in tests) + Drizzle ORM
- **Styling:** Tailwind CSS
- **Config & Validation:** `yaml` + `zod` (for `config/policy.yaml` and API payloads)
- **Testing (TDD):** Vitest (unit tests for `src/domain/*`, integration tests for DB/service lifecycle)

### 3.2 Versioned Policy Config (`config/policy.yaml`)
`config/policy.yaml` is the single source of truth for global FY27 scheme rules, loaded and validated with Zod at runtime (and passed directly into domain functions for deterministic testing):

```yaml
version: "FY27-v1"
effective_from: "2026-07-01"
currency: "AUD"

rates:
  base: 0.05
  accelerator: 0.08

team_targets_dollars:
  SMB: 40000
  Enterprise: 80000

splits:
  default_owner_pct: 50
  warn_when_unconfirmed: true

payment:
  eligible_invoice_statuses: ["Paid"]
  rollover_attainment: "cash_basis"

clawback:
  window_days: 90
  default_rate: 0.05
  reduce_attainment: false

validation:
  detect_duplicates: true
  detect_date_swap: true
```

A read-only **"Policy: FY27-v1"** button in the header opens a modal showing the active policy YAML/rules.

### 3.3 SQLite Schema (Drizzle ORM)

All monetary amounts are stored as **integer cents** (e.g., `$14,200` → `1420000`) to eliminate floating-point drift. Rates are stored as basis points or validated decimals with integer rounding to nearest cent (`Math.round`).

**The 6 Core ERD Tables:**
1. **`sales_reps`**
   - `staff_id` (TEXT PK, e.g. `REP-01`)
   - `work_email` (TEXT UNIQUE NOT NULL)
   - `payroll_name` (TEXT NOT NULL — canonical name for Xero Payroll)
   - `aliases_json` (TEXT NOT NULL — JSON array of known CRM name spellings, e.g. `["Sam Lee", "Lee, Sam", "Samuel Lee"]`) *(Builder/design call to support alias resolution cleanly)*
   - `hubspot_owner_id` (TEXT UNIQUE NOT NULL)
   - `xero_employee_id` (TEXT UNIQUE NOT NULL)
   - `slack_user_id` (TEXT UNIQUE NOT NULL)

2. **`rep_targets`**
   - `target_id` (TEXT PK)
   - `staff_id` (TEXT FK → `sales_reps.staff_id` NOT NULL)
   - `team` (TEXT NOT NULL — `'SMB' | 'Enterprise'`)
   - `monthly_target_cents` (INTEGER NOT NULL — e.g. `4000000` or `8000000`)
   - `effective_from` (TEXT NOT NULL — ISO `YYYY-MM-DD`)
   - `effective_to` (TEXT NULL — ISO `YYYY-MM-DD`, null while active)
   - `note` (TEXT NULL)

3. **`deals`**
   - `deal_id` (TEXT PK — e.g. `BL-1038`)
   - `client_name` (TEXT NOT NULL)
   - `owner_staff_id` (TEXT FK → `sales_reps.staff_id` NOT NULL)
   - `co_owner_staff_id` (TEXT FK → `sales_reps.staff_id` NULL)
   - `owner_split_pct` (INTEGER NOT NULL DEFAULT 50 — `100` for solo deals, `50` or `60` etc. for split deals)
   - `split_confirmed` (INTEGER NOT NULL DEFAULT 0 — boolean `0/1`, `1` when backed by Slack note or Karen confirmation)
   - `split_note` (TEXT NULL — e.g. `Mark: "Tom found it, do 60/40"`)
   - `close_date` (TEXT NOT NULL — ISO `YYYY-MM-DD`)
   - `value_cents` (INTEGER NOT NULL)
   - `stage` (TEXT NOT NULL — `'Closed Won' | 'Closed Lost'`)
   - `cancelled_date` (TEXT NULL — ISO `YYYY-MM-DD`, from Ops cancellations)
   - `clawback_rate_override` (REAL NULL — nullable override e.g. `0.08`, otherwise uses `policy.clawback.default_rate`)
   - `is_excluded` (INTEGER NOT NULL DEFAULT 0 — e.g. when Karen marks `BL-1046` as duplicate or confirms `BL-1056` as Feb out-of-period)
   - `exclusion_reason` (TEXT NULL)

4. **`invoices`**
   - `invoice_id` (TEXT PK)
   - `xero_invoice_id` (TEXT UNIQUE NOT NULL)
   - `deal_id` (TEXT FK → `deals.deal_id` NOT NULL)
   - `status` (TEXT NOT NULL — `'Paid' | 'Unpaid' | 'Part paid' | 'Not sent'`)
   - `total_amount_cents` (INTEGER NOT NULL)
   - `amount_paid_cents` (INTEGER NOT NULL)
   - `amount_due_cents` (INTEGER NOT NULL)
   - `fully_paid_date` (TEXT NULL — ISO `YYYY-MM-DD`; determines payout month for rollovers)

5. **`payout_runs`**
   - `run_id` (TEXT PK — e.g. `RUN-2026-11`)
   - `period_month` (TEXT NOT NULL — `2026-11`)
   - `policy_version` (TEXT NOT NULL — `FY27-v1`)
   - `status` (TEXT NOT NULL — `'DRAFT' | 'PENDING_MARK' | 'APPROVED' | 'PAID'`)
   - `mark_feedback` (TEXT NULL — populated when Mark clicks Request Update)
   - `approved_by_mark` (TEXT NULL — timestamp + user ID)
   - `approved_by_karen` (TEXT NULL — timestamp + user ID)
   - `created_at` (TEXT NOT NULL — ISO timestamp)

6. **`commission_calc_log`**
   - `log_id` (TEXT PK)
   - `run_id` (TEXT FK → `payout_runs.run_id` NOT NULL)
   - `staff_id` (TEXT FK → `sales_reps.staff_id` NOT NULL)
   - `deal_id` (TEXT FK → `deals.deal_id` NOT NULL)
   - `outcome` (TEXT NOT NULL — `'INCLUDED' | 'ROLLED_OVER' | 'CLAWBACK' | 'EXCLUDED'`)
   - `split_pct_applied` (INTEGER NOT NULL — e.g. `100`, `50`, `60`, `40`)
   - `credited_value_cents` (INTEGER NOT NULL — deal value after split; `0` if rolled over/excluded, or deal value for clawback)
   - `applied_rate` (REAL NOT NULL — `0.05`, `0.08`, or blended effective rate when straddling target; exact breakdown lives in `calc_snapshot`)
   - `commission_amount_cents` (INTEGER NOT NULL — positive payout or negative clawback)
   - `rule_reason` (TEXT NOT NULL — plain-English explanation for reps & finance)
   - `calc_snapshot_json` (TEXT NOT NULL — immutable JSON: policy version, rep target, prior cumulative attainment, base cents @ 5%, accel cents @ 8%, invoice status, split/clawback details)

**Supporting Table for Option A (Exception Queue & Blocker Gate):**
7. **`run_exceptions`**
   - `exception_id` (TEXT PK)
   - `run_id` (TEXT FK → `payout_runs.run_id` NOT NULL)
   - `severity` (TEXT NOT NULL — `'BLOCKER' | 'WARNING' | 'AUTO_CLEANED'`)
   - `type` (TEXT NOT NULL — `'MISSING_OWNER' | 'MISSING_DEAL_ID' | 'SUSPECTED_DUPLICATE' | 'DATE_SWAP' | 'UNCONFIRMED_SPLIT' | 'CLAWBACK_RATE_CHECK' | 'ALIAS_RESOLVED' | 'VALUE_NORMALIZED' | 'CLOSED_LOST_EXCLUDED' | 'SLACK_SPLIT_APPLIED'`)
   - `status` (TEXT NOT NULL — `'OPEN' | 'RESOLVED' | 'ACKNOWLEDGED'`)
   - `deal_id` (TEXT NULL — null for quarantined rows like Row 16 missing Deal ID or `BL-1050` before promotion into `deals`)
   - `source_row_ref` (TEXT NOT NULL — e.g. `hubspot_nov_2026.csv:row-16`)
   - `title` (TEXT NOT NULL)
   - `description` (TEXT NOT NULL)
   - `raw_payload_json` (TEXT NOT NULL — preserves raw quarantined row fields so Karen can fix & promote it into `deals` + `invoices`)
   - `resolution_action` (TEXT NULL — e.g. `ASSIGN_OWNER`, `ASSIGN_DEAL_ID`, `EXCLUDE_DUPLICATE`, `KEEP_BOTH`, `FIX_DATE`, `CONFIRM_OUT_OF_PERIOD`, `SET_SPLIT`, `SET_CLAWBACK_RATE`, `EXCLUDE_ROW`)
   - `resolution_note` (TEXT NULL)
   - `sync_back_to_source` (INTEGER NOT NULL DEFAULT 0 — visual indicator badge *"Flagged for HubSpot sync"* when Karen fixes source data locally)
   - `resolved_at` (TEXT NULL)

---

## 4. Mock Data & Ingestion Rules (`mock_data/`)

Static files mirror Brightline's actual spreadsheets verbatim, split cleanly into 4 mock source feeds matching the target architecture diagram *(Design call: separates HubSpot CRM fields from Xero Invoice metadata while preserving every value from the challenge workbook verbatim)*:
- `mock_data/hubspot_nov_2026.csv` — All 27 rows verbatim (columns A–G: `Deal ID,Client,Owner,Co-owner,Close date,Value ($),Stage`), preserving dirty inputs (`Sam Lee`, `Lee, Sam`, duplicate `BL-1045`/`BL-1046`, `BL-1056` date `11/02/2026`, Row 16 blank Deal ID, `BL-1059` `" 14,500 "`, `BL-1050` blank Owner, `BL-1052` Closed Lost). See **Appendix A** for the complete table.
- `mock_data/xero_invoices_nov_2026.json` — Xero invoice status & payment records for every Won deal (matching column H of the workbook plus realistic synthetic `xero_invoice_id` UUIDs and partial-payment split for `BL-1048` Part paid: `$15,500` paid / `$15,500` due; keyed by `deal_id`, with Row 16 Waratah Print & Design matched by `client_name` + `total_amount_cents` until Karen assigns a `deal_id`). Also includes `BL-1029` Pinnacle Retail (`fully_paid_date: "2026-11-12"`).
- `mock_data/reps_and_targets.json` — All 6 reps, aliases, IDs, and effective-dated target history (including Priya's `2026-07-01..2026-09-30` SMB `$40k` → `2026-10-01..` Enterprise `$80k`).
- `mock_data/october_rollovers.json` — `BL-1029` Pinnacle Retail (`Mei Tan`, close `2026-10-28`, `$20,000`, `fully_paid_date: 2026-11-12`).
- `mock_data/ops_cancellations.json` — `BL-0987` Westend Gyms (`Jack Reid`, close `2026-09-02`, `$16,000`, `cancelled_date: 2026-11-20`).
- `mock_data/slack_splits.json` — `BL-1051` Kingsford Accountants (`owner_split_pct: 60`, note: `Mark: "Tom found it, do 60/40"`).

### Ingestion Classification Behaviour
When Karen clicks **"Run Monthly Sync"**:
1. **Auto-Cleaned (`severity: 'AUTO_CLEANED'`, `status: 'RESOLVED'`):**
   - Rep alias lookup: `Sam Lee` (`BL-1041`, `BL-1053`) and `Lee, Sam` (`BL-1055`) resolve to `REP-01` (`Samuel Lee`).
   - Dirty number string: `BL-1059` (`" 14,500 "`) trims & parses cleanly to `1450000` cents.
   - Stage filter: `BL-1052` (`Closed Lost`) is stored in `deals` and logged in `commission_calc_log` as `EXCLUDED`.
   - Slack split match: `BL-1051` (`60/40`) applies `owner_split_pct = 60`, `split_confirmed = 1`, with Mark's quote attached.
2. **Quarantined Hard Blockers (`severity: 'BLOCKER'`, `status: 'OPEN'`):**
   - **Missing Owner (`BL-1050` Metro Physio, `$7,500`, Paid):** Held in `run_exceptions.raw_payload_json` (not inserted into `deals` yet so FK integrity is preserved). Karen can **Assign Rep** (promotes into `deals` + `invoices` and marks `sync_back_to_source = 1`) OR **Mark House Deal / Exclude**.
   - **Missing Deal ID (Row 16 Waratah Print & Design, Jack Reid, `$11,200`, Paid):** Held in `run_exceptions.raw_payload_json`. Karen can **Assign Deal ID** (prefilled suggestion e.g. `BL-1064`, validated unique, promotes into `deals` + `invoices`, sets `sync_back_to_source = 1`) OR **Exclude Row**.
3. **Flagged Warnings (`severity: 'WARNING'`, `status: 'OPEN'`):**
   - **Suspected Duplicate (`BL-1045` & `BL-1046` Greenleaf Childcare, Jack Reid, `11/11/2026`, `$9,800`):** Both initially load into `deals`, flagged as a duplicate pair on `(client_name, owner_staff_id, close_date, value_cents)`. Karen can **"Exclude BL-1046 as Duplicate"** (sets `is_excluded = 1`) OR **"Keep Both (Confirm Valid)"**.
   - **Suspected Date Swap (`BL-1056` Oakridge Plumbing, Mei Tan, `11/02/2026`, `$6,900`):** Parsed as Australian `DD/MM/YYYY` → `2026-02-11` (outside `2026-11`), while swapping day/month yields `2026-11-02` (inside `2026-11`). Initially held out of Nov payouts (`EXCLUDED` as out-of-period) until Karen clicks **"Fix Date to 02/11/2026 & Include"** (updates `close_date` to `2026-11-02`, flags `sync_back_to_source = 1`) OR **"Confirm Feb 2026 (Keep Excluded)"**.
   - **Unconfirmed Split Ratios (`BL-1042` Northside Logistics, `BL-1063` Redgum Construction):** Have a co-owner with no matching Slack override. Defaults to `50/50` per `policy.yaml`, flagged as Warning so Karen can **"Confirm 50/50"** OR **"Override Split (e.g. 60/40 or 40/60)"** with a reason.
   - **Clawback Rate Check (`BL-0987` Westend Gyms, Jack Reid, `$16,000`, cancelled day 79):** Defaults to `-5%` (`-$800`), flagged as Warning so Karen can **"Confirm 5% (-$800)"** OR **"Override to 8% (-$1,280)"**.

**Blocker Gate Rule:** `POST /api/runs/[id]/status` transitioning `DRAFT` → `PENDING_MARK` **rejects with HTTP 409** if any `run_exceptions` row has `severity = 'BLOCKER'` and `status = 'OPEN'`. Open `WARNING` rows do not hard-block submission, but are prominently highlighted to both Karen (confirmation prompt) and Mark (in his review view).

---

## 5. Deterministic Commission Calculation Rules

All rules confirmed with the user:

1. **Eligibility & Cash-Basis Attainment (`period_month = 2026-11`):**
   - `stage !== 'Closed Won'` → `EXCLUDED` (`"Deal stage is Closed Lost"`).
   - `is_excluded === 1` → `EXCLUDED` (with Karen's `exclusion_reason`, e.g. `"Excluded as duplicate of BL-1045"`).
   - Out-of-period `close_date` (e.g. `2026-02-11` on `BL-1056` before fix) AND not a paid rollover from a prior month → `EXCLUDED` (`"Close date 2026-02-11 is outside 2026-11"`).
   - Invoice status not in `policy.payment.eligible_invoice_statuses` (`Unpaid`, `Part paid`, `Not sent`) → `ROLLED_OVER` (`"Invoice is Unpaid / Part paid / Not sent in Xero — rolled over until paid in full"`).
   - Prior-month rollover with `fully_paid_date` inside `2026-11` (`BL-1029`, closed `2026-10-28`, paid `2026-11-12`) → `INCLUDED` in `2026-11` and **counts toward the rep's November target pool (cash-basis attainment)**.
2. **Effective-Dated Target Lookup:**
   - For each rep, select the `rep_targets` row active on the run's period (`effective_from <= '2026-11-30'` and `(effective_to IS NULL OR effective_to >= '2026-11-01')`). For Priya Shah in Nov 2026, this resolves to Enterprise `$80,000` (not her pre-Oct SMB `$40,000`).
3. **Splits:**
   - Solo deal: owner gets `100%` of `value_cents`.
   - Split deal: owner gets `owner_split_pct%`, co-owner gets `(100 - owner_split_pct)%` (using exact integer rounding, ensuring `owner_credited + co_owner_credited === value_cents`).
   - Each participant gets their own `COMMISSION_CALC_LOG` row scoped by `staff_id`.
4. **Chronological Marginal Tiering (5% / 8%):**
   - *(Design call)* Sort each rep's `INCLUDED` deals deterministically by `(sort_date ASC, deal_id ASC)`, where `sort_date` is `close_date` for deals closed in `period_month` (`2026-11`), and `fully_paid_date` for prior-month rollovers paid in `period_month` (e.g., `BL-1029` uses `2026-11-12`).
   - Track cumulative credited value (`cum_before`).
   - If a deal straddles the rep's monthly target (`cum_before < target` and `cum_after > target`), split its credited value cleanly:
     - `base_portion = target - cum_before` earned at `policy.rates.base` (`5%`)
     - `accel_portion = credited_value - base_portion` earned at `policy.rates.accelerator` (`8%`)
   - Store `{ policyVersion, targetCents, cumBeforeCents, cumAfterCents, basePortionCents, baseCommissionCents, accelPortionCents, accelCommissionCents, baseRate, accelRate }` in `calc_snapshot_json`.
5. **90-Day Clawbacks:**
   - For deals with `cancelled_date` inside `period_month` where `daysBetween(close_date, cancelled_date) <= policy.clawback.window_days` (`90`):
   - Emit a `CLAWBACK` row with `commission_amount_cents = -Math.round(credited_value_cents * clawback_rate)` (where `clawback_rate = deal.clawback_rate_override ?? policy.clawback.default_rate`).
   - Clawbacks deduct from net payout and do **not** reduce the rep's November sales attainment (`reduce_attainment: false`).
6. **Zero & Negative Net Payout Handling (Xero Payroll Export):** *(Design call)*
   - Reps with `net_payout_cents === 0` are omitted from the Xero Payroll CSV (no `$0.00` one-off payment rows) while still shown in the dashboard rep table.
   - If a rep's clawbacks exceed earned commission (`net_payout_cents < 0`), Xero Payroll CSV clamps the payout to `$0.00` (omits the rep from the earnings CSV, since Xero one-off earnings cannot be negative) and the dashboard surfaces the remaining debt as **"Carried-forward clawback balance"** (with the KPI strip showing **Xero Payable Total** cleanly).

### Expected Reference Numbers (Verified for TDD Golden Tests)
- **Samuel Lee** (SMB `$40,000`): `$51,500` credited (`BL-1041` `$12k`, `BL-1055` `$17.5k`, `BL-1047` `$22k`) → `$40k @ 5%` + `$11.5k @ 8%` = **`$2,920.00`**. (`BL-1053` `$15k` rolled over.)
- **Priya Shah** (Enterprise `$80,000` effective Oct 1): `$142,500` credited (`BL-1042` 50% `$30k`, `BL-1058` `$37.5k`, `BL-1049` `$48k`, `BL-1063` 50% `$27k`) → `$80k @ 5%` + `$62.5k @ 8%` = **`$9,000.00`**.
- **Tom Burke** (SMB `$40,000`): `$87,600` credited (`BL-1038` `$14.2k`, `BL-1042` 50% `$30k`, `BL-1057` `$13.3k`, `BL-1059` `$14.5k`, `BL-1051` 60% `$15.6k`) → `$40k @ 5%` + `$47.6k @ 8%` = **`$5,808.00`**. (`BL-1043` `$18.5k` rolled over.)
- **Aisha Khan** (Enterprise `$80,000`): `$192,000` credited (`BL-1040` `$42k`, `BL-1044` `$95k`, `BL-1061` `$28k`, `BL-1063` 50% `$27k`) → `$80k @ 5%` + `$112k @ 8%` = **`$12,960.00`**. (`BL-1052` Closed Lost excluded.)
- **Mei Tan** (SMB `$40,000`):
  - Before `BL-1056` date fix: `$51,400` credited (`BL-1039` `$11.8k`, `BL-1029` `$20k`, `BL-1051` 40% `$10.4k`, `BL-1062` `$9.2k`) → **`$2,912.00`**.
  - After fixing `BL-1056` (`$6.9k`) to `2026-11-02`: `$58,300` credited → **`$3,464.00`**. (`BL-1048` `$31k` Part paid rolled over.)
- **Jack Reid** (SMB `$40,000`):
  - Initial (with dup `BL-1046`, without Waratah): `$28,000 @ 5%` (`$1,400`) − `BL-0987` (`$800`) = **`$600.00`**.
  - After excluding dup `BL-1046` & assigning ID to Waratah (`$11.2k`): `$29,400 @ 5%` (`$1,470`) − `BL-0987` (`$800`) = **`$670.00`**. (`BL-1060` `$10.6k` rolled over.)
- **`BL-1050` Metro Physio (`$7,500`)**: Adds `$375` (at 5%) or `$600` (at 8%) depending on which rep Karen assigns it to.

---

## 6. API Surface (`src/app/api/`)

| Endpoint | Method | Purpose |
|---|---|---|
| `/api/runs/current` | `GET` | Returns active `RUN-2026-11` state: run metadata, KPIs, exceptions (grouped by severity), per-rep summaries, all `commission_calc_log` rows, reps list, and active `policy.yaml`. |
| `/api/runs/sync` | `POST` | Runs mock ingestion from `mock_data/`, seeds/upserts reps, targets, deals, invoices, exceptions, creates `RUN-2026-11` (`DRAFT`), and executes initial calculation. |
| `/api/exceptions/[id]` | `PATCH` | Applies Karen's fix (`ASSIGN_OWNER`, `ASSIGN_DEAL_ID`, `EXCLUDE_DUPLICATE`, `KEEP_BOTH`, `FIX_DATE`, `CONFIRM_OUT_OF_PERIOD`, `SET_SPLIT`, `SET_CLAWBACK_RATE`, `EXCLUDE_ROW`), writes audit note + `sync_back_to_source`, and automatically triggers run recalculation. |
| `/api/deals/[id]/split` | `PATCH` | Lets Karen update any split deal's `owner_split_pct` + `split_note` (e.g. after Mark sends a `Request Update` note) and automatically triggers run recalculation. |
| `/api/runs/[id]/recalculate` | `POST` | Re-runs the deterministic calculation engine against current `deals`/`invoices`/`rep_targets` + `config/policy.yaml` and refreshes `commission_calc_log`. |
| `/api/runs/[id]/status` | `POST` | Workflow transitions: `SUBMIT_TO_MARK` (`DRAFT` → `PENDING_MARK`, blocked if open `BLOCKER` > 0), `MARK_APPROVE` (`PENDING_MARK` → `APPROVED`), `MARK_REQUEST_UPDATE` (`PENDING_MARK` → `DRAFT` with `mark_feedback`), `KAREN_FINALIZE` (`APPROVED` → `PAID`). |
| `/api/runs/[id]/export` | `GET` | Returns Xero Payroll Draft Pay Run CSV (`?format=csv`, downloadable) or structured JSON preview (`?format=json`) containing `xero_employee_id`, `payroll_name`, `period_month`, `earnings_line`, and exact `amount_aud`. |
| `/api/demo/reset` | `POST` | Wipes `run_exceptions`, `commission_calc_log`, `payout_runs`, `invoices`, `deals`, and resets to pre-sync empty state (or optionally seeds fresh sync) so the demo can be re-run cleanly. |

---

## 7. Role-Switched Dashboard UX

Single-page App Router client shell backed by the API routes above, with a clean, high-contrast finance aesthetic (Tailwind CSS):

1. **Global Header Bar:**
   - Brand title (**Brightline Commission Hub**), active period/status badge (`Nov 2026 · DRAFT / PENDING_MARK / APPROVED / PAID`), clickable **`Policy: FY27-v1`** modal trigger, **Role Switcher** (`Karen (Finance)` | `Mark (Sales Director)` | `Sales Rep`), and **`Reset Demo`** button.
2. **Karen (Finance) View:**
   - **Pre-sync state:** Clean onboarding card showing the 4 mock sources (HubSpot Nov 2026 CSV, Xero Invoices, Ops Cancellations, Slack Splits) and a prominent **"Run Monthly Sync"** CTA.
   - **Mark Feedback Banner:** Shown prominently whenever Mark bounces a run back with `Request Update`, displaying his note + a quick action to edit any deal's split and recalculate.
   - **KPI Strip:** Total Net Payout, Included Deals, Rolled Over Deals (tracked for Dec), and Open Blockers / Warnings count.
   - **Exceptions Queue:**
     - **Blockers (red):** Inline fix controls (`Assign Rep` dropdown + Save for `BL-1050`; `Assign Deal ID` input prefilled `BL-1064` + Save for Waratah; plus `Exclude` option).
     - **Warnings (amber):** Inline one-click resolution controls (`Exclude BL-1046 as Duplicate` / `Keep Both`; `Fix Date to 02/11/2026` / `Keep Excluded`; `Confirm 50/50` / `Override Split 60/40`; `Confirm 5% (-$800)` / `Override 8% (-$1,280)`).
     - **Resolved / Auto-cleaned Strip (collapsible):** Shows resolved items with Karen's audit notes, *"Flagged for HubSpot sync"* badges, and the auto-normalised items (Sam Lee aliases, `" 14,500 "`, Closed Lost, Slack 60/40 split).
   - **Rep Payout Summary Table:** All 6 reps with Team, Target, Credited Value, Base (5%), Accelerator (8%), Clawbacks, and Net Payout. Clicking any rep expands their full `COMMISSION_CALC_LOG` lines (Included, Rolled Over, Clawback, Excluded) with inline split edit ability if Mark requested a split change.
   - **Footer / Action Bar:** `Recalculate`, **`Submit to Mark`** (disabled with tooltip while Open Blockers > 0), and once `APPROVED`: **`Preview Draft Pay Run & Download Xero CSV`** + **`Mark as Paid`**.
3. **Mark (Sales Director) View:**
   - Executive summary KPIs (Total Commission Liability, Team Attainment %, Reps in Accelerator, Active Overrides/Clawbacks).
   - Clean 6-rep review table + highlighted **Overrides & Exceptions Summary** (e.g. `BL-1051` 60/40 split, `BL-0987` clawback, Priya's Oct 1 `$80k` target, and any acknowledged warnings).
   - When status is `PENDING_MARK`: **`Approve Run`** button and **`Request Update`** form (with quick preset chip like *"Change BL-1042 Northside Logistics to 60/40 for Priya"* or custom note).
4. **Sales Rep View:**
   - Rep selector dropdown (6 reps, defaulting to **Mei Tan** or **Samuel Lee**).
   - Target progress bar (`Credited Value / Monthly Target`, clearly showing when 8% accelerator kicks in, plus effective-dated team badge for Priya).
   - **Itemised Commission Statement** pulled strictly from `COMMISSION_CALC_LOG` filtered by `staff_id`, grouped into **Paid This Month**, **Rolled Over to Next Month** (with plain-English Xero invoice reasons), and **Clawbacks / Adjustments**, with expandable math breakdown from `calc_snapshot_json`.

---

## 8. TDD & Verification Strategy

Following `test-driven-development`, every core behavior is built red-green-refactor:
1. **Policy Loader Tests (`policy.test.ts`):** Loads `config/policy.yaml`, validates schema via Zod, rejects invalid rates/missing fields.
2. **Ingestion Parser Tests (`ingestion.test.ts`):** Verifies all 27 November CSV rows + 3 auxiliary lists produce exact expected clean deals, 2 Blockers (`BL-1050`, Row 16), 5 Warnings (`BL-1046` dup, `BL-1056` date swap, `BL-1042`/`BL-1063` splits, `BL-0987` clawback rate), and auto-cleaned audit entries (Sam Lee aliases, `" 14,500 "`, `BL-1052` Closed Lost, `BL-1051` 60/40).
3. **Calculator Engine Tests (`calculator.test.ts`):** Pure unit tests covering solo deals, split deals (50/50 & 60/40), marginal tier straddling, effective-dated target lookup (Priya Sep vs Oct/Nov), cash-basis rollover (`BL-1029`), unpaid/part-paid/not-sent rollovers, 90-day clawback (inside vs outside 90 days, 5% vs 8% override, attainment unaffected), and exact golden numbers for all 6 reps.
4. **Xero Export Tests (`xero-export.test.ts`):** Verifies CSV header/columns, canonical `payroll_name` (`Samuel Lee`, never `Sam Lee`), integer-cent formatting, and zero-payout handling.
5. **SQLite/Service Integration Tests (`workflow.integration.test.ts`):** Runs against `:memory:` SQLite via Drizzle—tests full sync → blocker gate rejection (`409`) → resolving `BL-1050`, Waratah, `BL-1046`, `BL-1056` → automatic recalculation → `Submit to Mark` → `Request Update` → split edit → `Mark Approve` → `Xero Export` → `Mark Paid` → `Reset Demo`.

---

## 9. Decisions & What's Left to the Builder

### Decided by User
- Stack: Next.js + SQLite + Drizzle + Tailwind, TDD (`using-superpowers`).
- Exception handling: Option A (Exception Queue + Blocker Gate with inline fixes).
- Rollover attainment: Cash-basis attainment (rollovers count toward target in the payout month).
- Architecture: Approach 1 (Pure Domain Engine + Thin Next.js API Routes) + `config/policy.yaml`.
- Scope: No AI features in this prototype.

### Proposed Defaults Confirmed / Adopted
- `Part paid` (`BL-1048`) rolls over until paid in full.
- Tier-crossing deals use chronological marginal splitting across the target boundary.
- Clawback (`BL-0987`) defaults to `-5%` (`-$800`), overridable to `-8%` by Karen, and does not reduce monthly sales attainment.
- Local fixes to missing HubSpot fields badge as *"Flagged for HubSpot sync"* to demonstrate source-of-truth awareness.

### Left to the Builder
- Exact Tailwind component structure, visual styling polish, and icon choices (e.g., `lucide-react`).
- Exact Drizzle migration/bootstrap script (`drizzle-kit push` or auto-init on first DB open so `npm run dev` works out of the box with zero manual DB steps).
- Exact Xero Payroll CSV column headers (standard Xero Payroll one-off earnings CSV format: `EmployeeID,PayrollName,PayPeriod,EarningsType,Description,AmountAUD`).

---

## Appendix A: Verbatim Brightline November 2026 Dataset

### A.1 Reps & Targets
| `staff_id` | Payroll Name | Aliases | Team | Monthly Target | Effective Dates & Note |
|---|---|---|---|---|---|
| `REP-01` | Samuel Lee | `Sam Lee`, `Lee, Sam`, `Samuel Lee` | SMB | `$40,000` | `2026-07-01` → active |
| `REP-02` | Priya Shah | `Priya Shah` | SMB → Enterprise | `$40,000` → `$80,000` | SMB `2026-07-01..2026-09-30`; Enterprise `2026-10-01` → active ("Moved from SMB on 1 Oct") |
| `REP-03` | Tom Burke | `Tom Burke` | SMB | `$40,000` | `2026-07-01` → active |
| `REP-04` | Aisha Khan | `Aisha Khan` | Enterprise | `$80,000` | `2026-07-01` → active |
| `REP-05` | Jack Reid | `Jack Reid` | SMB | `$40,000` | `2026-07-01` → active |
| `REP-06` | Mei Tan | `Mei Tan` | SMB | `$40,000` | `2026-07-01` → active |

### A.2 `HubSpot Nov 2026` (All 27 Rows Verbatim)
| Row | Deal ID | Client | Owner | Co-owner | Close date | Value | Stage | Xero invoice |
|---|---|---|---|---|---|---|---|---|
| 2 | `BL-1038` | Pacific Freight Co | Tom Burke | | `02/11/2026` | `$14,200` | Closed Won | Paid |
| 3 | `BL-1039` | Hillcrest Medical Centre | Mei Tan | | `02/11/2026` | `$11,800` | Closed Won | Paid |
| 4 | `BL-1040` | Northern Rivers Council | Aisha Khan | | `03/11/2026` | `$42,000` | Closed Won | Paid |
| 5 | `BL-1041` | Harbour Dental | Sam Lee | | `03/11/2026` | `$12,000` | Closed Won | Paid |
| 6 | `BL-1042` | Northside Logistics | Priya Shah | Tom Burke | `05/11/2026` | `$60,000` | Closed Won | Paid |
| 7 | `BL-1043` | Coastal Cafes Group | Tom Burke | | `06/11/2026` | `$18,500` | Closed Won | Unpaid |
| 8 | `BL-1054` | Silverwater Storage | Jack Reid | | `06/11/2026` | `$8,400` | Closed Won | Paid |
| 9 | `BL-1055` | Crestview Schools | Lee, Sam | | `09/11/2026` | `$17,500` | Closed Won | Paid |
| 10 | `BL-1044` | Apex Engineering | Aisha Khan | | `10/11/2026` | `$95,000` | Closed Won | Paid |
| 11 | `BL-1045` | Greenleaf Childcare | Jack Reid | | `11/11/2026` | `$9,800` | Closed Won | Paid |
| 12 | `BL-1046` | Greenleaf Childcare | Jack Reid | | `11/11/2026` | `$9,800` | Closed Won | Paid |
| 13 | `BL-1056` | Oakridge Plumbing | Mei Tan | | `11/02/2026` | `$6,900` | Closed Won | Paid |
| 14 | `BL-1057` | Eastside Fitness | Tom Burke | | `12/11/2026` | `$13,300` | Closed Won | Paid |
| 15 | `BL-1047` | Summit Legal | Samuel Lee | | `14/11/2026` | `$22,000` | Closed Won | Paid |
| 16 | *(blank)* | Waratah Print & Design | Jack Reid | | `16/11/2026` | `$11,200` | Closed Won | Paid |
| 17 | `BL-1048` | Bayview Hotels | Mei Tan | | `17/11/2026` | `$31,000` | Closed Won | Part paid |
| 18 | `BL-1058` | Southern Cross Security | Priya Shah | | `18/11/2026` | `$37,500` | Closed Won | Paid |
| 19 | `BL-1049` | Ridge Mining Services | Priya Shah | | `19/11/2026` | `$48,000` | Closed Won | Paid |
| 20 | `BL-1059` | Bluewater Marinas | Tom Burke | | `20/11/2026` | `" 14,500 "` | Closed Won | Paid |
| 21 | `BL-1050` | Metro Physio | *(blank)* | | `21/11/2026` | `$7,500` | Closed Won | Paid |
| 22 | `BL-1060` | Greenway Landscaping | Jack Reid | | `23/11/2026` | `$10,600` | Closed Won | Unpaid |
| 23 | `BL-1051` | Kingsford Accountants | Tom Burke | Mei Tan | `24/11/2026` | `$26,000` | Closed Won | Paid |
| 24 | `BL-1061` | Meridian Insurance Brokers | Aisha Khan | | `25/11/2026` | `$28,000` | Closed Won | Paid |
| 25 | `BL-1062` | Clearwater Vets | Mei Tan | | `26/11/2026` | `$9,200` | Closed Won | Paid |
| 26 | `BL-1052` | Orbit Software | Aisha Khan | | `27/11/2026` | `$14,000` | Closed Lost | *(blank)* |
| 27 | `BL-1053` | Lakeside Aged Care | Sam Lee | | `28/11/2026` | `$15,000` | Closed Won | Not sent |
| 28 | `BL-1063` | Redgum Construction | Priya Shah | Aisha Khan | `30/11/2026` | `$54,000` | Closed Won | Paid |

### A.3 `Karen's other lists`
- **Unpaid from October:** `BL-1029` | Pinnacle Retail | Mei Tan | Close `28/10/2026` | `$20,000` | Invoice paid `12/11/2026`
- **Ops cancellations:** `BL-0987` | Westend Gyms | Jack Reid | Close `02/09/2026` | `$16,000` | Client cancelled `20/11/2026`
- **Slack split note:** `BL-1051` | Kingsford Accountants | Tom Burke / Mei Tan | `Mark: "Tom found it, do 60/40"`
