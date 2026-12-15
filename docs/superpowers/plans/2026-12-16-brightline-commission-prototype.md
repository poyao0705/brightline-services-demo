# Brightline Services Commission Prototype Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a clickable, database-backed sales commission reconciliation prototype for Brightline Services (November 2026) with Next.js, SQLite, Drizzle ORM, Tailwind CSS, `config/policy.yaml`, and full Vitest TDD coverage.

**Architecture:** Pure, framework-free domain modules in `src/domain/` (policy validation, multi-source ingestion & anomaly classification, deterministic integer-cent commission calculator, and Xero Payroll exporter) drive a local SQLite database via Drizzle ORM (`src/db/`) and transactional service layer (`src/services/`). Thin Next.js App Router API routes (`src/app/api/`) power a single role-switched Tailwind dashboard for Karen (Finance), Mark (Sales Director), and Sales Reps.

**Tech Stack:** Next.js 15 (App Router, TypeScript), React 19, Tailwind CSS v4, `better-sqlite3`, Drizzle ORM, `yaml`, `zod`, `lucide-react`, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-16-brightline-commission-prototype-design.md`

## Global Constraints
- All monetary calculations and database money columns use **integer cents** (`value_cents`, `monthly_target_cents`, `credited_value_cents`, `commission_amount_cents`); never float dollars in math.
- All scheme rates, default team targets, payment trigger statuses, clawback window/rate, and validation toggles come from `config/policy.yaml` (`FY27-v1`), validated by Zod—zero hardcoded scheme constants inside `src/domain/calculator.ts` or `src/domain/ingestion.ts`.
- All 27 rows of `HubSpot Nov 2026`, 6 reps + effective-dated targets, and 3 auxiliary lists from Spec Appendix A must be seeded verbatim in `mock_data/`.
- `DEALS.deal_id` (PK) and `DEALS.owner_staff_id` (FK) stay strictly `NOT NULL`; quarantined rows (`BL-1050` missing owner, Row 16 missing Deal ID) live in `run_exceptions.raw_payload_json` until Karen resolves and promotes them.
- `DRAFT → PENDING_MARK` must return HTTP `409` if any `run_exceptions` row has `severity = 'BLOCKER'` and `status = 'OPEN'`.
- No AI/LLM features, no real auth/SSO, no external network calls at runtime.

## Review Focus
1. **Duplicate Deal ID on Waratah resolution:** Entering an existing `deal_id` (e.g., `BL-1038`) when fixing Row 16 must fail cleanly with a validation error (`400`/`409`), never an unhandled SQLite UNIQUE crash. *(Pinned in Task 5 & Task 6)*
2. **Idempotent Monthly Sync:** Calling `POST /api/runs/sync` when `RUN-2026-11` already exists must reset/re-sync cleanly without crashing on PK collisions. *(Pinned in Task 5)*
3. **Mutations while run is locked:** Attempting to resolve an exception or edit a split while run status is `PENDING_MARK`, `APPROVED`, or `PAID` must reject with `409` so approved numbers cannot drift. *(Pinned in Task 5 & Task 6)*
4. **Exact cent conservation on splits:** Splitting any deal value (including odd cents) must guarantee `ownerCreditedCents + coOwnerCreditedCents === deal.valueCents`. *(Pinned in Task 3)*
5. **Excluding a quarantined Blocker:** Resolving `BL-1050` or Row 16 via `EXCLUDE_ROW` must clear the Blocker Gate without inserting invalid rows into `deals`. *(Pinned in Task 5)*

---

## File Structure

```text
brightline-services-demo/
├── config/policy.yaml
├── mock_data/
│   ├── hubspot_nov_2026.csv
│   ├── xero_invoices_nov_2026.json
│   ├── reps_and_targets.json
│   ├── october_rollovers.json
│   ├── ops_cancellations.json
│   └── slack_splits.json
├── src/
│   ├── domain/
│   │   ├── types.ts
│   │   ├── policy.ts
│   │   ├── ingestion.ts
│   │   ├── calculator.ts
│   │   └── xero-export.ts
│   ├── db/
│   │   ├── schema.ts
│   │   └── index.ts
│   ├── services/
│   │   └── commission-service.ts
│   ├── components/
│   │   ├── CommissionDashboard.tsx
│   │   ├── KarenView.tsx
│   │   ├── MarkView.tsx
│   │   ├── RepStatementView.tsx
│   │   ├── PolicyModal.tsx
│   │   └── XeroPreviewModal.tsx
│   └── app/
│       ├── layout.tsx
│       ├── globals.css
│       ├── page.tsx
│       └── api/
│           ├── runs/current/route.ts
│           ├── runs/sync/route.ts
│           ├── runs/[id]/recalculate/route.ts
│           ├── runs/[id]/status/route.ts
│           ├── runs/[id]/export/route.ts
│           ├── exceptions/[id]/route.ts
│           ├── deals/[id]/split/route.ts
│           └── demo/reset/route.ts
└── tests/
    ├── domain/
    │   ├── policy.test.ts
    │   ├── ingestion.test.ts
    │   ├── calculator.test.ts
    │   └── xero-export.test.ts
    └── integration/
        ├── workflow.integration.test.ts
        └── api.routes.test.ts
```

---

### Task 1: Project Scaffold, Policy Config & Verbatim Mock Data

**Files:**
- Create: `package.json`, `tsconfig.json`, `next.config.ts`, `postcss.config.mjs`, `vitest.config.ts`, `drizzle.config.ts`, `.gitignore`
- Create: `config/policy.yaml`
- Create: `mock_data/hubspot_nov_2026.csv`, `mock_data/xero_invoices_nov_2026.json`, `mock_data/reps_and_targets.json`, `mock_data/october_rollovers.json`, `mock_data/ops_cancellations.json`, `mock_data/slack_splits.json`
- Create: `src/domain/types.ts`, `src/domain/policy.ts`
- Test: `tests/domain/policy.test.ts`

**Interfaces:**
- Produces:
  - `PolicyConfig` type in `src/domain/types.ts` (plus shared domain interfaces for reps, targets, deals, invoices, exceptions, calc logs, summaries, Xero rows)
  - `parsePolicyYaml(yamlText: string): PolicyConfig` and `loadPolicyFromFile(filePath?: string): { policy: PolicyConfig; rawYaml: string }` in `src/domain/policy.ts`

- [ ] **Step 1: Initialize project files and install dependencies**

Create `package.json` with scripts (`dev`, `build`, `start`, `test`, `test:watch`, `typecheck`), Next.js 15, React 19, Tailwind CSS v4 (`@tailwindcss/postcss`, `tailwindcss`), `better-sqlite3`, `drizzle-orm`, `yaml`, `zod`, `lucide-react`, and devDependencies (`typescript`, `@types/node`, `@types/react`, `@types/react-dom`, `@types/better-sqlite3`, `vitest`, `drizzle-kit`). Create `tsconfig.json` (with `@/*` path alias to `./src/*`), `next.config.ts` (`serverExternalPackages: ["better-sqlite3"]`), `postcss.config.mjs`, `vitest.config.ts`, `drizzle.config.ts`, and `.gitignore` (ignoring `node_modules`, `.next`, `data/*.db`, `data/*.db-*`).
Run: `npm install`
Expected: Exit code 0, `better-sqlite3` native module ready.

- [ ] **Step 2: Create `config/policy.yaml` and all 6 verbatim `mock_data/*` files**

Write `config/policy.yaml` matching Spec §3.2 (`FY27-v1`, `base: 0.05`, `accelerator: 0.08`, `SMB: 40000`, `Enterprise: 80000`, `default_owner_pct: 50`, `warn_when_unconfirmed: true`, `eligible_invoice_statuses: ["Paid"]`, `rollover_attainment: "cash_basis"`, `window_days: 90`, `default_rate: 0.05`, `reduce_attainment: false`, `detect_duplicates: true`, `detect_date_swap: true`).
Write the 6 `mock_data/` files verbatim from Spec Appendix A:
- `mock_data/hubspot_nov_2026.csv` — exact 27 data rows (columns `Deal ID,Client,Owner,Co-owner,Close date,Value ($),Stage`), keeping `" 14,500 "` on `BL-1059`, blank Deal ID on Waratah (Row 16), blank Owner on `BL-1050`, `11/02/2026` on `BL-1056`, `Sam Lee` & `Lee, Sam`, duplicate `BL-1045`/`BL-1046`, `BL-1052` Closed Lost.
- `mock_data/xero_invoices_nov_2026.json` — invoice records for all 26 Closed Won Nov rows + `BL-1029` Oct rollover (keyed by `dealId` or `matchClientName` + `totalAmountCents` for Row 16 Waratah; `BL-1048` Part paid has `totalAmountCents: 3100000`, `amountPaidCents: 1550000`, `amountDueCents: 1550000`, `fullyPaidDate: null`; `BL-1029` has `fullyPaidDate: "2026-11-12"`).
- `mock_data/reps_and_targets.json`, `mock_data/october_rollovers.json`, `mock_data/ops_cancellations.json`, `mock_data/slack_splits.json` matching Appendix A.1 and A.3 verbatim.

- [ ] **Step 3: Write failing test for policy loader (`tests/domain/policy.test.ts`)**

```ts
import { describe, it, expect } from "vitest";
import { loadPolicyFromFile, parsePolicyYaml } from "@/domain/policy";

describe("policy loader", () => {
  it("loads and validates config/policy.yaml", () => {
    const { policy, rawYaml } = loadPolicyFromFile();
    expect(policy.version).toBe("FY27-v1");
    expect(policy.rates).toEqual({ base: 0.05, accelerator: 0.08 });
    expect(policy.teamTargetsCents).toEqual({ SMB: 4_000_000, Enterprise: 8_000_000 });
    expect(policy.payment.eligibleInvoiceStatuses).toEqual(["Paid"]);
    expect(policy.payment.rolloverAttainment).toBe("cash_basis");
    expect(policy.clawback).toEqual({ windowDays: 90, defaultRate: 0.05, reduceAttainment: false });
    expect(rawYaml).toContain('version: "FY27-v1"');
  });

  it("rejects invalid rates or missing required fields", () => {
    expect(() => parsePolicyYaml("version: FY27\nrates:\n  base: -0.1\n  accelerator: 0.08\n")).toThrow();
    expect(() => parsePolicyYaml("version: ''")).toThrow();
  });
});
```

- [ ] **Step 4: Run test to verify it fails**

Run: `npx vitest run tests/domain/policy.test.ts`
Expected: FAIL — cannot resolve `@/domain/policy`.

- [ ] **Step 5: Implement `src/domain/types.ts` and `src/domain/policy.ts`**

Create `src/domain/types.ts` exporting clean TypeScript interfaces (`PolicyConfig`, `SalesRep`, `RepTarget`, `DealRecord`, `InvoiceRecord`, `ExceptionSeverity`, `ExceptionType`, `ExceptionStatus`, `RunExceptionDraft`, `RunExceptionRecord`, `CalcOutcome`, `CalcSnapshot`, `CalcLogEntry`, `RepPayoutSummary`, `RunStatus`, `XeroExportRow`, `XeroPayRunPreview`).
Implement `parsePolicyYaml(yamlText: string): PolicyConfig` (parses YAML with `yaml.parse`, validates with Zod ensuring `0 < base < 1`, `0 < accelerator < 1`, positive team targets converted to `teamTargetsCents`, positive integer `window_days`, `0 <= default_owner_pct <= 100`) and `loadPolicyFromFile(filePath?: string)` defaulting to `path.join(process.cwd(), "config/policy.yaml")`.

- [ ] **Step 6: Run test to verify it passes**

Run: `npx vitest run tests/domain/policy.test.ts`
Expected: PASS (2/2 tests).

- [ ] **Step 7: Commit**

```bash
git add .
git commit -m "chore: scaffold Next.js + Drizzle + Vitest, add policy.yaml and verbatim mock_data"
```

---

### Task 2: Pure Ingestion & Anomaly Detection Engine

**Files:**
- Create: `src/domain/ingestion.ts`
- Test: `tests/domain/ingestion.test.ts`

**Interfaces:**
- Consumes: `PolicyConfig`, `SalesRep`, `DealRecord`, `InvoiceRecord`, `RunExceptionDraft` from `src/domain/types.ts`; `loadPolicyFromFile` from `src/domain/policy.ts`
- Produces:
  - `parseMoneyToCents(raw: string): { cents: number; wasNormalized: boolean }`
  - `parseAuDate(raw: string, periodMonth: string): { isoDate: string; suspectedSwapIsoDate: string | null }`
  - `resolveRepAlias(rawName: string, reps: SalesRep[]): { rep: SalesRep | null; wasAlias: boolean }`
  - `ingestMonthlySources(input: RawMonthlySources, policy: PolicyConfig): IngestionResult` returning `{ deals: DealRecord[]; invoices: InvoiceRecord[]; exceptions: RunExceptionDraft[] }`

- [ ] **Step 1: Write failing tests in `tests/domain/ingestion.test.ts`**

Assert:
1. `parseMoneyToCents("$14,200")` → `{ cents: 1_420_000, wasNormalized: false }`; `parseMoneyToCents(" 14,500 ")` → `{ cents: 1_450_000, wasNormalized: true }`.
2. `parseAuDate("02/11/2026", "2026-11")` → `{ isoDate: "2026-11-02", suspectedSwapIsoDate: null }`; `parseAuDate("11/02/2026", "2026-11")` → `{ isoDate: "2026-02-11", suspectedSwapIsoDate: "2026-11-02" }`.
3. `resolveRepAlias("Sam Lee", reps)` and `resolveRepAlias("Lee, Sam", reps)` resolve to `REP-01` (`Samuel Lee`) with `wasAlias: true`; `"Samuel Lee"` resolves with `wasAlias: false`.
4. Full verbatim `mock_data/` ingestion for `periodMonth: "2026-11"` produces:
   - Exactly **2 `BLOCKER`** exceptions: `MISSING_OWNER` (`BL-1050`, Metro Physio, `$7,500` in `rawPayload` with matched Paid invoice) and `MISSING_DEAL_ID` (Row 16, Waratah Print & Design, Jack Reid, `$11,200` in `rawPayload` with matched Paid invoice). Neither row appears in `result.deals`.
   - Exactly **5 `WARNING`** exceptions: `SUSPECTED_DUPLICATE` (`BL-1046`, referencing `BL-1045`), `DATE_SWAP` (`BL-1056`, `isoDate: "2026-02-11"`, `suggestedDate: "2026-11-02"`), two `UNCONFIRMED_SPLIT` (`BL-1042` Priya/Tom, `BL-1063` Priya/Aisha), and `CLAWBACK_RATE_CHECK` (`BL-0987`, Jack Reid, 79 days).
   - `AUTO_CLEANED` entries for `Sam Lee` (`BL-1041`, `BL-1053`), `Lee, Sam` (`BL-1055`), `BL-1059` (`" 14,500 "`), `BL-1052` (`Closed Lost`), and `BL-1051` (`60/40` Slack split).
   - `result.deals` contains 25 Nov deals + `BL-1029` (Oct rollover) + `BL-0987` (Ops cancellation) = **27 deals**; `BL-1051` has `ownerSplitPct: 60`, `splitConfirmed: true`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/domain/ingestion.test.ts`
Expected: FAIL — cannot resolve `@/domain/ingestion`.

- [ ] **Step 3: Implement `src/domain/ingestion.ts`**

Implement RFC-4180-safe CSV line parser (handles quoted `"$14,200"` and `" 14,500 "`), `parseMoneyToCents`, `parseAuDate`, `resolveRepAlias`, and `ingestMonthlySources`:
- Matches Xero invoices to deals by `dealId`, falling back to `(clientName, totalAmountCents)` for rows with blank Deal ID so quarantined Waratah preserves its Paid invoice metadata inside `rawPayload`.
- Quarantines rows with blank Deal ID (`MISSING_DEAL_ID`) or blank/unresolvable Owner (`MISSING_OWNER`) into `exceptions` without adding them to `deals`.
- Detects duplicate pairs on `(clientName, ownerStaffId, closeDate, valueCents)` when `policy.validation.detectDuplicates` is true, flagging the later row (`BL-1046`).
- Detects date swaps when `policy.validation.detectDateSwap` is true and swapping DD/MM puts the date inside `periodMonth`.
- Applies `slack_splits` overrides (marking `splitConfirmed: true`) and flags other co-owned deals when `policy.splits.warnWhenUnconfirmed` is true.
- Merges `october_rollovers` (`BL-1029`) and `ops_cancellations` (`BL-0987`), emitting `CLAWBACK_RATE_CHECK` for cancellations within `policy.clawback.windowDays`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/domain/ingestion.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/domain/ingestion.ts tests/domain/ingestion.test.ts
git commit -m "feat: add pure ingestion parser and anomaly detector with TDD"
```

---

### Task 3: Pure Deterministic Commission Calculator

**Files:**
- Create: `src/domain/calculator.ts`
- Test: `tests/domain/calculator.test.ts`

**Interfaces:**
- Consumes: `PolicyConfig`, `SalesRep`, `RepTarget`, `DealRecord`, `InvoiceRecord`, `CalcLogEntry`, `RepPayoutSummary` from `src/domain/types.ts`
- Produces:
  - `resolveRepTarget(staffId: string, periodMonth: string, targets: RepTarget[], policy: PolicyConfig): RepTarget`
  - `splitCents(totalCents: number, ownerPct: number): { ownerCents: number; coOwnerCents: number }`
  - `daysBetweenIso(startIso: string, endIso: string): number`
  - `calculatePayoutRun(input: { runId: string; periodMonth: string; reps: SalesRep[]; targets: RepTarget[]; deals: DealRecord[]; invoices: InvoiceRecord[]; policy: PolicyConfig }): { logs: CalcLogEntry[]; summaries: RepPayoutSummary[]; totals: { totalNetPayoutCents: number; totalXeroPayableCents: number; totalCarryForwardCents: number; includedCount: number; rolledOverCount: number; clawbackCount: number; excludedCount: number } }`

- [ ] **Step 1: Write failing tests in `tests/domain/calculator.test.ts`**

Include tests for:
1. `resolveRepTarget` for Priya Shah: returns SMB `$40,000` (`4_000_000`) for `2026-09` and Enterprise `$80,000` (`8_000_000`) for `2026-10` and `2026-11`.
2. `splitCents`: `splitCents(2_600_000, 60)` → `{ ownerCents: 1_560_000, coOwnerCents: 1_040_000 }`; odd-cent conservation `splitCents(101, 50)` → `ownerCents + coOwnerCents === 101` (`51 + 50`) and `splitCents(100, 33)` → `33 + 67 === 100`.
3. Marginal tier straddling: rep with `$40,000` target and deals `$30,000` (Nov 2) + `$20,000` (Nov 10) earns `$1,500` on deal 1 (`5%`), and on deal 2 earns `$500` (`$10k @ 5%`) + `$800` (`$10k @ 8%`) = `$1,300`, with exact `calcSnapshot` fields (`basePortionCents: 1_000_000`, `accelPortionCents: 1_000_000`).
4. Rollover & non-eligible invoice statuses: `Unpaid`, `Part paid`, `Not sent` emit `ROLLED_OVER` with `$0` commission; `Closed Lost` and `isExcluded: true` emit `EXCLUDED`.
5. Clawback boundary: 79 days (`2026-09-02` → `2026-11-20`) triggers `-5%` (`-$800`), override `0.08` triggers `-8%` (`-$1,280`), 91 days does NOT trigger clawback; clawback does NOT reduce rep's monthly sales attainment.
6. Negative net payout: Jack with `$18,200` earned (`$910`) and `-8%` clawback (`-$1,280`) yields `netPayoutCents: -37_000`, `xeroPayableCents: 0`, `carryForwardClawbackCents: 37_000`.
7. **Golden Brightline November 2026 totals** (using `ingestMonthlySources` on verbatim `mock_data/`):
   - Initial sync state: Samuel `$2,920.00`, Priya `$9,000.00`, Tom `$5,808.00`, Aisha `$12,960.00`, Mei `$2,912.00`, Jack `$600.00`.
   - Post-fix state (exclude `BL-1046`, fix `BL-1056` to `2026-11-02`, promote Waratah as `BL-1064`, assign `BL-1050` to Jack Reid): Mei `$3,464.00`, Jack `$1,045.00` (`$8.4k + $9.8k + $11.2k + $7.5k = $36.9k @ 5% = $1,845 - $800`), other 4 unchanged.
   - Verify sort order for Mei Tan puts `BL-1039` (`2026-11-02`), `BL-1056` (`2026-11-02`), `BL-1029` (`sort_date: 2026-11-12` via `fullyPaidDate`), `BL-1051` (`2026-11-24`), `BL-1062` (`2026-11-26`).

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/domain/calculator.test.ts`
Expected: FAIL — cannot resolve `@/domain/calculator`.

- [ ] **Step 3: Implement `src/domain/calculator.ts`**

Implement `resolveRepTarget`, `splitCents` (`ownerCents = Math.round(totalCents * ownerPct / 100)`, `coOwnerCents = totalCents - ownerCents`), `daysBetweenIso`, and `calculatePayoutRun` following Spec §5 Rules 1–6 strictly (all rates/thresholds read from `policy`, zero hardcoded scheme numbers).

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/domain/calculator.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/domain/calculator.ts tests/domain/calculator.test.ts
git commit -m "feat: add deterministic integer-cent commission calculator with TDD"
```

---

### Task 4: Pure Xero Payroll Exporter

**Files:**
- Create: `src/domain/xero-export.ts`
- Test: `tests/domain/xero-export.test.ts`

**Interfaces:**
- Consumes: `RepPayoutSummary`, `SalesRep`, `XeroPayRunPreview` from `src/domain/types.ts`
- Produces:
  - `buildXeroPayRun(input: { runId: string; periodMonth: string; policyVersion: string; reps: SalesRep[]; summaries: RepPayoutSummary[] }): XeroPayRunPreview` (returns `{ runId, periodMonth, policyVersion, totalPayableCents, rows, omittedReps, csv }`)

- [ ] **Step 1: Write failing tests in `tests/domain/xero-export.test.ts`**

Assert:
1. CSV header is `EmployeeID,PayrollName,PayPeriod,EarningsType,Description,AmountAUD`.
2. Uses canonical `payrollName` (`Samuel Lee`, never `Sam Lee`), formats cents as two-decimal AUD (`2920.00`), and RFC-4180 escapes fields containing commas/quotes.
3. Omits reps with `netPayoutCents === 0` from CSV rows and lists them in `omittedReps` with reason `"Zero net payout"`.
4. Omits reps with `netPayoutCents < 0` from CSV rows, lists them in `omittedReps` with `carryForwardCents: Math.abs(netPayoutCents)` and reason `"Negative net payout — clawback carried forward"`, and `totalPayableCents` equals the exact sum of positive CSV rows.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/domain/xero-export.test.ts`
Expected: FAIL — cannot resolve `@/domain/xero-export`.

- [ ] **Step 3: Implement `src/domain/xero-export.ts`**

Implement `buildXeroPayRun` using canonical `xeroEmployeeId` and `payrollName`, omitting `xeroPayableCents <= 0` rows from CSV while returning full structured `rows` and `omittedReps` for the Draft Pay Run preview modal.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/domain/xero-export.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/domain/xero-export.ts tests/domain/xero-export.test.ts
git commit -m "feat: add Xero Payroll CSV and Draft Pay Run exporter with TDD"
```

---

### Task 5: SQLite + Drizzle Schema & Commission Service Layer

**Files:**
- Create: `src/db/schema.ts`, `src/db/index.ts`
- Create: `src/services/commission-service.ts`
- Test: `tests/integration/workflow.integration.test.ts`

**Interfaces:**
- Consumes: `loadPolicyFromFile` (`src/domain/policy.ts`), `ingestMonthlySources` (`src/domain/ingestion.ts`), `calculatePayoutRun` (`src/domain/calculator.ts`), `buildXeroPayRun` (`src/domain/xero-export.ts`)
- Produces:
  - Drizzle tables in `src/db/schema.ts`: `salesReps`, `repTargets`, `deals`, `invoices`, `payoutRuns`, `commissionCalcLog`, `runExceptions`
  - `createDb(dbPath: string): { db: AppDb; sqlite: Database }` and `getDb(): AppDb` in `src/db/index.ts`
  - `CommissionServiceError` (with `statusCode: 400 | 404 | 409`) and `createCommissionService(db: AppDb, opts?: { mockDataDir?: string; policyPath?: string })` with methods: `getCurrentRunView()`, `syncMonthlyRun()`, `resolveException(exceptionId, payload)`, `updateDealSplit(dealId, payload)`, `recalculateRun(runId)`, `transitionRunStatus(runId, payload)`, `exportXeroRun(runId)`, `resetDemo()`

- [ ] **Step 1: Write failing integration tests in `tests/integration/workflow.integration.test.ts`**

Use `:memory:` SQLite DB per test. Verify:
1. Initial `getCurrentRunView()` returns `run: null` before sync.
2. `syncMonthlyRun()` creates `RUN-2026-11` (`DRAFT`), persists 6 reps, 7 target rows, 27 deals, 26 invoices (`BL-1052` Closed Lost has no invoice), 2 open `BLOCKER`s, 5 open `WARNING`s, and `commission_calc_log` rows matching initial golden totals. Calling `syncMonthlyRun()` a second time is idempotent (no crash, same clean state).
3. `transitionRunStatus("RUN-2026-11", { action: "SUBMIT_TO_MARK" })` throws `CommissionServiceError` with `statusCode: 409` while Blockers are open.
4. Resolving Row 16 Waratah with existing `dealId: "BL-1038"` throws `CommissionServiceError` with `statusCode: 409` (Review Focus #1).
5. Resolving Row 16 Waratah with `ASSIGN_DEAL_ID: "BL-1064"` promotes deal + invoice into SQLite with `syncBackToSource: true`; resolving `BL-1050` with `ASSIGN_OWNER: "REP-05"` promotes deal + invoice; excluding `BL-1046` (`EXCLUDE_DUPLICATE`) and fixing `BL-1056` (`FIX_DATE` to `2026-11-02`) automatically recalculates Mei (`$3,464.00`) and Jack (`$1,045.00`).
6. Separate test: resolving `BL-1050` and Row 16 via `EXCLUDE_ROW` clears both Blockers without inserting invalid rows into `deals` and unlocks `SUBMIT_TO_MARK` (Review Focus #5).
7. Full approval loop: `SUBMIT_TO_MARK` (`PENDING_MARK`) → attempting `resolveException` or `updateDealSplit` while `PENDING_MARK` throws `409` (Review Focus #3) → `MARK_REQUEST_UPDATE` with feedback returns to `DRAFT` → `updateDealSplit("BL-1042", { ownerSplitPct: 60, note: "Mark: Priya sourced" })` recalculates Priya (`+$36k` instead of `$30k`) and Tom (`+$24k` instead of `$30k`) → `SUBMIT_TO_MARK` → `MARK_APPROVE` (`APPROVED`) → `exportXeroRun` returns valid CSV with `Samuel Lee` → `KAREN_FINALIZE` (`PAID`) → `resetDemo()` clears run/deals/exceptions back to `run: null`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/integration/workflow.integration.test.ts`
Expected: FAIL — cannot resolve `@/db` / `@/services/commission-service`.

- [ ] **Step 3: Implement `src/db/schema.ts`, `src/db/index.ts`, and `src/services/commission-service.ts`**

- `src/db/schema.ts`: Exact 7 SQLite tables from Spec §3.3 using Drizzle `sqliteTable`, `text`, `integer`, `real`.
- `src/db/index.ts`: Enables `PRAGMA foreign_keys = ON`, runs idempotent `CREATE TABLE IF NOT EXISTS` DDL on init so both `data/brightline.db` and `:memory:` boot zero-config.
- `src/services/commission-service.ts`: Implements all 8 service methods with Zod payload validation, strict `DRAFT`-only guard on mutations (`409`), duplicate `deal_id` check on `ASSIGN_DEAL_ID` (`409`), Blocker Gate check on `SUBMIT_TO_MARK` (`409`), and automatic `recalculateRun` after every fix or split edit.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/integration/workflow.integration.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/db src/services tests/integration/workflow.integration.test.ts
git commit -m "feat: add Drizzle SQLite schema and commission workflow service"
```

---

### Task 6: Next.js API Route Handlers

**Files:**
- Create: `src/app/api/_lib/service.ts` (singleton service accessor + `handleApiError` mapping `CommissionServiceError` & `ZodError` to JSON responses + test-override hook)
- Create: `src/app/api/runs/current/route.ts`
- Create: `src/app/api/runs/sync/route.ts`
- Create: `src/app/api/exceptions/[id]/route.ts`
- Create: `src/app/api/deals/[id]/split/route.ts`
- Create: `src/app/api/runs/[id]/recalculate/route.ts`
- Create: `src/app/api/runs/[id]/status/route.ts`
- Create: `src/app/api/runs/[id]/export/route.ts`
- Create: `src/app/api/demo/reset/route.ts`
- Test: `tests/integration/api.routes.test.ts`

**Interfaces:**
- Consumes: `createCommissionService`, `CommissionServiceError` from `src/services/commission-service.ts`
- Produces: All 8 HTTP REST endpoints defined in Spec §6

- [ ] **Step 1: Write failing route handler tests in `tests/integration/api.routes.test.ts`**

Inject an `:memory:` service via `setCommissionServiceForTests`. Assert:
1. `GET /api/runs/current` → `200` with `{ run: null, policy }`.
2. `POST /api/runs/sync` → `200` with populated `RUN-2026-11`, `openBlockerCount: 2`.
3. `POST /api/runs/RUN-2026-11/status` (`SUBMIT_TO_MARK`) → `409` JSON error while blockers open.
4. `PATCH /api/exceptions/[waratahId]` with `{ action: "ASSIGN_DEAL_ID", dealId: "BL-1038" }` → `409`; invalid payload `{}` → `400`.
5. Resolve blockers via `PATCH /api/exceptions/[id]`, submit & approve via `POST /api/runs/RUN-2026-11/status`, then verify `GET /api/runs/RUN-2026-11/export?format=csv` returns `200`, `Content-Type: text/csv; charset=utf-8`, `Content-Disposition: attachment; filename="brightline-xero-payroll-2026-11.csv"`, and body containing `Samuel Lee`.
6. `POST /api/demo/reset` → `200` and subsequent `GET /api/runs/current` returns `run: null`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/integration/api.routes.test.ts`
Expected: FAIL — cannot resolve route modules.

- [ ] **Step 3: Implement `src/app/api/_lib/service.ts` and all 8 Route Handlers**

Keep every route handler thin (~15–30 lines): parse JSON/params, call `getCommissionService()`, return `NextResponse.json(...)` (or `new NextResponse(csv, { headers })` for `?format=csv`), and delegate errors to `handleApiError(err)`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/integration/api.routes.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/app/api tests/integration/api.routes.test.ts
git commit -m "feat: add Next.js REST API routes for sync, exceptions, approval, and Xero export"
```

---

### Task 7: Role-Switched Finance Dashboard UI & End-to-End Verification

**Files:**
- Create: `src/app/layout.tsx`, `src/app/globals.css`, `src/app/page.tsx`
- Create: `src/components/CommissionDashboard.tsx`
- Create: `src/components/KarenView.tsx`
- Create: `src/components/MarkView.tsx`
- Create: `src/components/RepStatementView.tsx`
- Create: `src/components/PolicyModal.tsx`
- Create: `src/components/XeroPreviewModal.tsx`

**Interfaces:**
- Consumes: All 8 REST endpoints under `/api/*` and `RunView` response types from `src/services/commission-service.ts`
- Produces: Complete clickable Brightline Commission Hub web app

- [ ] **Step 1: Create `src/app/layout.tsx`, `src/app/globals.css`, and `PolicyModal.tsx` / `XeroPreviewModal.tsx`**

Configure Tailwind CSS v4 in `globals.css` with crisp finance typography (`Inter` / tabular numerals `tabular-nums` for all currency columns). Build `PolicyModal.tsx` (displays structured `FY27-v1` rules + raw `config/policy.yaml` tab) and `XeroPreviewModal.tsx` (shows Draft Pay Run table, any omitted/carried-forward reps, and **"Download Xero CSV"** button hitting `/api/runs/RUN-2026-11/export?format=csv`).

- [ ] **Step 2: Build `KarenView.tsx`**

Implement:
- Pre-sync onboarding card listing the 4 mock feeds (HubSpot Nov 2026 CSV, Xero Invoices, Ops Cancellations, Slack Splits) + **"Run Monthly Sync"** CTA.
- Mark feedback banner when `run.markFeedback` is present.
- 4-card KPI Strip (Total Xero Payable, Included Deals, Rolled Over Deals, Open Blockers / Warnings) + Carry-forward clawback callout if any rep is negative.
- **Exceptions Queue**:
  - **Blockers (red cards):** `BL-1050` rep dropdown + optional note + *"Assign Rep & Recalculate"* / *"Exclude"*; Row 16 Waratah Deal ID input (prefilled `BL-1064`) + *"Assign Deal ID & Recalculate"* / *"Exclude"*.
  - **Warnings (amber cards):** `BL-1046` (*"Exclude as Duplicate"* / *"Keep Both"*), `BL-1056` (*"Fix Date to 02/11/2026 & Include"* / *"Confirm Feb 2026 (Exclude)"*), `BL-1042` & `BL-1063` (*"Confirm 50/50"* / *"Override 60/40"* / *"Override 40/60"*), `BL-0987` (*"Confirm 5% (-$800)"* / *"Override 8% (-$1,280)"*).
  - **Resolved & Auto-Cleaned Strip (collapsible):** Audit notes, *"Flagged for HubSpot sync"* badges, Sam Lee aliases, `" 14,500 "`, Closed Lost, Slack 60/40 note.
- **Rep Payout Summary Table:** 6 reps with expandable `COMMISSION_CALC_LOG` drawer showing outcome badges (`INCLUDED`, `ROLLED_OVER`, `CLAWBACK`, `EXCLUDED`), plain-English `ruleReason`, tier math breakdown, and inline split edit popover (calls `PATCH /api/deals/[id]/split`) while in `DRAFT`.
- Sticky/bottom Action Bar: `Recalculate`, **`Submit to Mark`** (disabled with clear Blocker count tooltip when `openBlockerCount > 0`), and once `APPROVED` / `PAID`: **`Preview & Export Xero CSV`** + **`Mark as Paid`**.

- [ ] **Step 3: Build `MarkView.tsx` and `RepStatementView.tsx`**

- `MarkView.tsx`: Executive KPIs (Total Commission Liability, Team Attainment %, Reps in Accelerator, Overrides & Clawbacks), 6-rep review table, highlighted Overrides & Acknowledged Warnings card (including Priya's Oct 1 `$80k` target badge), and when `PENDING_MARK`: **`Approve Run`** + **`Request Update`** form with quick preset chip (*"Change BL-1042 Northside Logistics to 60/40 for Priya"*).
- `RepStatementView.tsx`: Rep dropdown (defaulting to **Mei Tan**, easy switch to **Samuel Lee**, **Priya Shah**, **Jack Reid**, **Tom Burke**, **Aisha Khan**), target progress bar showing 5% base vs 8% accelerator threshold and effective-dated team badge, and itemised statement grouped into **Paid This Month**, **Rolled Over to Next Month**, and **Clawbacks / Adjustments**, with expandable math breakdown from `calcSnapshot`.

- [ ] **Step 4: Wire `CommissionDashboard.tsx` and `src/app/page.tsx`**

Implement top bar (`Brightline Commission Hub`, `Nov 2026 · <STATUS>` badge, `Policy: FY27-v1` button, Role Switcher tabs `Karen (Finance)` | `Mark (Sales Director)` | `Sales Rep`, and `Reset Demo` button), inline error toast banner, and instant state refresh after every mutation.

- [ ] **Step 5: Run full test suite, typecheck, and production build**

Run: `npm test && npm run typecheck && npm run build`
Expected: All unit & integration tests PASS, zero TypeScript errors, clean Next.js production build.

- [ ] **Step 6: Live end-to-end smoke verification**

Start the dev/prod server locally (`npm run dev`), verify the complete demo script end-to-end (Run Monthly Sync → Blocker Gate locked → resolve `BL-1050`, Waratah, `BL-1046`, `BL-1056` → live recalculation updates Mei to `$3,464.00` and Jack to `$1,045.00` → Submit to Mark → Mark Request Update → Karen edits `BL-1042` split → Mark Approves → Preview & Download Xero CSV → inspect Sales Rep statement for Mei & Samuel → Reset Demo).

- [ ] **Step 7: Commit**

```bash
git add src/app src/components
git commit -m "feat: add role-switched Brightline Commission Hub dashboard"
```
