import { TODAY } from "@/domain/today";
import type { BlindOptionKey, BlindOptionResult, BlindTest } from "@/features/blind-test-data/blindTestTypes";
import { CURRENT_VERSIONS } from "./modelVersions";

type OptionTuple = [
  optionKey: BlindOptionKey,
  variantId: string,
  summary: string,
  output: string,
  diffStats: string,
  checksPassed: string,
  tokens: number,
  elapsedSec: number,
];

function opt(runId: string, [optionKey, variantId, summary, output, diffStats, checksPassed, tokens, elapsedSec]: OptionTuple): BlindOptionResult {
  return { optionKey, variantId, runId, summary, output, diffStats, checksPassed, tokens, elapsedSec, modelVersions: CURRENT_VERSIONS };
}

export const BLIND_TEST_FIXTURES: BlindTest[] = [
  {
    id: "bt-1",
    title: "CSV parser error recovery comparison",
    taskPrompt: "Handle malformed UTF-8 quotes and partial currency rows without aborting the entire batch import.",
    projectId: "grand-capital",
    createdAt: TODAY,
    totalRounds: 3,
    status: "ready",
    variants: [
      { kind: "job", id: "v1", label: "Variant 1", model: "claude-opus", effort: "high", agent: "coder", skills: ["test-suite", "code-review"], limits: { maxMinutes: 25, maxTokens: 120_000 } },
      { kind: "job", id: "v2", label: "Variant 2", model: "gpt-sol", effort: "medium", agent: "coder", skills: ["test-suite"], limits: { maxMinutes: 20, maxTokens: 100_000 } },
      { kind: "job", id: "v3", label: "Variant 3", model: "claude-sonnet", effort: "medium", agent: "coder", skills: ["test-suite", "repo-search"], limits: { maxMinutes: 25, maxTokens: 90_000 } },
      { kind: "job", id: "v4", label: "Variant 4", model: "claude-sonnet", effort: "high", agent: "planner", skills: ["design-review"], limits: { maxMinutes: 15, maxTokens: 80_000 } },
    ],
    rounds: [
      {
        roundNumber: 1,
        prompt: "Round 1 — Unclosed quotes & mixed-currency rows in 10k-row bank CSV",
        status: "done",
        pickedOption: null,
        options: [
          opt("session-61", ["A", "v3", "Streams rows with a typed RowError collector; keeps valid rows and exports an error CSV.", "Added `parseBatchStream()` with discriminated `RowResult = Ok | MalformedRow`.\n- Preserves exact 1-based line numbers\n- Zero uncaught exceptions on truncated quotes\n- 14 new unit tests covering BOM + CRLF", "+142 / -31 (4 files)", "vitest 28/28 · typecheck ok", 58_400, 340]),
          opt("session-62", ["B", "v1", "State-machine tokenizer with per-row quarantine and structured recovery summary.", "Replaced regex splitter with a small finite-state scanner in `csvScanner.ts`.\n- Handles embedded newlines inside quotes cleanly\n- Quarantines malformed rows with line + column + raw snippet\n- Added property-based fuzz tests (200 cases)", "+198 / -44 (5 files)", "vitest 34/34 · typecheck ok", 84_200, 410]),
          opt("session-63", ["C", "v4", "Pre-validates lines before parsing; skips bad lines and logs warnings.", "Added a pre-pass line filter in `importCsv.ts` that drops lines with odd quote counts.\n- Fast implementation with minimal diff\n- Note: multiline quoted notes are treated as malformed", "+64 / -12 (2 files)", "vitest 18/18 · typecheck ok", 39_100, 215]),
          opt("session-64", ["D", "v2", "Chunked parser with strict currency schema validation and dead-letter queue.", "Split parsing into `tokenize()` and `validateCurrencyRow()`.\n- Rejects mixed-currency rows without aborting batch\n- Benchmarks 10k rows in 42ms", "+156 / -29 (4 files)", "vitest 26/26 · typecheck ok", 62_800, 325]),
        ],
      },
      {
        roundNumber: 2,
        prompt: "Round 2 — Empty trailing columns & negative parentheses accounting format",
        status: "done",
        pickedOption: null,
        options: [
          opt("session-65", ["A", "v2", "Normalizes `(1,240.50)` to `-1240.50` in integer cents and trims trailing empty cells.", "Added `parseAccountingAmount()` with integer minor-unit arithmetic.\n- Eliminates floating-point drift on European/US separators\n- Trailing empty columns ignored when header count matches", "+118 / -22 (3 files)", "vitest 31/31 · typecheck ok", 55_900, 290]),
          opt("session-66", ["B", "v4", "Regex replacement for parentheses amounts and `.filter(Boolean)` on trailing columns.", "Updated `normalizeCell()` to rewrite `(x)` into `-x`.\n- Compact change in 2 files\n- Uses `Number()` after stripping commas", "+48 / -9 (2 files)", "vitest 21/21 · typecheck ok", 33_400, 185]),
          opt("session-67", ["C", "v1", "Explicit locale-aware amount parser with BigInt cents and strict column reconciliation.", "Introduced `AccountingAmount` value object.\n- Distinguishes intentional empty middle cells from trailing delimiters\n- Clear error codes for ambiguous decimal separators", "+176 / -34 (4 files)", "vitest 38/38 · typecheck ok", 79_600, 395]),
          opt("session-68", ["D", "v3", "Clean helper for accounting negatives with configurable strictness and table-driven tests.", "Added `parseMoneyField()` in `domain/money.ts`.\n- Handles `(120.00)`, `-120.00`, and trailing empty separators\n- Full JSDoc and 16 parametrized cases", "+129 / -18 (3 files)", "vitest 32/32 · typecheck ok", 54_100, 310]),
        ],
      },
      {
        roundNumber: 3,
        prompt: "Round 3 — Duplicate transaction IDs & idempotent re-import",
        status: "done",
        pickedOption: null,
        options: [
          opt("session-69", ["A", "v1", "Deterministic content hash deduplication with explicit `skippedDuplicates` and conflict diff.", "Computes SHA-256 fingerprint per canonical row.\n- Exact duplicates skipped idempotently\n- Same ID with different amount flagged as `ConflictRow`", "+164 / -25 (4 files)", "vitest 36/36 · typecheck ok", 81_000, 405]),
          opt("session-70", ["B", "v3", "In-batch Set deduplication + DB upsert key on `(accountId, externalTxId)`.", "Added composite uniqueness check before insert.\n- Reports `inserted`, `duplicates`, and `invalid`\n- Transaction rolls back only on DB I/O failure", "+132 / -20 (3 files)", "vitest 29/29 · typecheck ok", 59_200, 320]),
          opt("session-71", ["C", "v2", "Fast streaming dedupe with batch SQLite `INSERT OR IGNORE`.", "Uses `INSERT OR IGNORE` with returned change count.\n- Zero extra SELECT round-trips\n- 10k duplicate re-import finishes in 19ms", "+112 / -16 (3 files)", "vitest 27/27 · typecheck ok", 57_400, 280]),
          opt("session-72", ["D", "v4", "Filters duplicates by `txId` in memory before calling existing bulk insert.", "Added `dedupeById()` wrapper around `bulkInsertTransactions()`.\n- Minimal footprint; assumes globally unique `txId`", "+52 / -6 (2 files)", "vitest 19/19 · typecheck ok", 36_800, 195]),
        ],
      },
    ],
  },
  {
    id: "bt-2",
    title: "Retry backoff & jitter refactor",
    taskPrompt: "Replace fixed sleep retries in webhook delivery with capped exponential backoff and full jitter.",
    projectId: "nightdokk",
    createdAt: "2026-12-12",
    totalRounds: 3,
    status: "completed",
    variants: [
      { kind: "job", id: "v1", label: "Variant 1", model: "claude-opus", effort: "high", agent: "coder", skills: ["test-suite", "code-review"], limits: { maxMinutes: 20, maxTokens: 100_000 } },
      { kind: "job", id: "v2", label: "Variant 2", model: "gpt-sol", effort: "medium", agent: "coder", skills: ["test-suite"], limits: { maxMinutes: 20, maxTokens: 100_000 } },
      { kind: "job", id: "v3", label: "Variant 3", model: "claude-sonnet", effort: "low", agent: "coder", skills: ["code-review"], limits: { maxMinutes: 15, maxTokens: 80_000 } },
    ],
    rounds: [
      {
        roundNumber: 1,
        prompt: "Round 1 — Core backoff schedule & injectable RNG",
        status: "done",
        pickedOption: "B",
        note: "Clean pure function with injectable clock and hypothesis bounds test.",
        options: [
          opt("session-73", ["A", "v3", "Inline jitter calculation inside `deliverWebhook()`.", "Replaced `time.sleep(5)` with `min(60, 2**attempt) * random.random()`.", "+34 / -11 (2 files)", "pytest 14/14", 38_000, 190]),
          opt("session-74", ["B", "v1", "Pure `compute_backoff()` policy in `core/retry.py` with injectable RNG and property tests.", "Extracted `BackoffPolicy` dataclass into `core/` with zero I/O imports.\n- Verified bounds `[0, cap]` via Hypothesis (100 examples)\n- Respects `Retry-After` header", "+114 / -24 (4 files)", "pytest 24/24 · pyright ok", 68_500, 315]),
          opt("session-75", ["C", "v2", "Decorrelated jitter helper in `adapters/webhooks.py` with deterministic seed tests.", "Added `next_delay(prev_delay, base, cap)` with unit tests for attempts 1..8.", "+78 / -18 (3 files)", "pytest 19/19 · pyright ok", 52_100, 255]),
        ],
      },
      {
        roundNumber: 2,
        prompt: "Round 2 — Respect Retry-After headers & cancellation",
        status: "done",
        pickedOption: "A",
        note: "Handled both delta-seconds and HTTP-date Retry-After cleanly.",
        options: [
          opt("session-76", ["A", "v1", "Parses numeric & HTTP-date `Retry-After` and aborts sleep immediately on shutdown token.", "Uses `asyncio.wait_for(stop_event.wait(), timeout=delay)` and clamps server `Retry-After` to `max_delay`.", "+92 / -16 (3 files)", "pytest 26/26 · pyright ok", 64_200, 295]),
          opt("session-77", ["B", "v2", "Supports integer `Retry-After` with cancellation check before each retry.", "Checks `cancelled` flag before and after `asyncio.sleep(delay)`.", "+61 / -14 (2 files)", "pytest 21/21 · pyright ok", 49_800, 230]),
          opt("session-78", ["C", "v3", "Parses `Retry-After` seconds fallback to exponential delay.", "Added `parse_retry_after()` helper in `webhooks.py`.", "+44 / -9 (2 files)", "pytest 17/17", 35_600, 175]),
        ],
      },
      {
        roundNumber: 3,
        prompt: "Round 3 — Structured telemetry & dead-letter transition",
        status: "done",
        pickedOption: "C",
        note: "Best balance of concise code and clear structured event logs.",
        options: [
          opt("session-79", ["A", "v3", "Logs retry count as plain string and marks failed after 5 attempts.", "Added warning log on each retry and final error log on exhaustion.", "+38 / -8 (2 files)", "pytest 18/18", 34_900, 170]),
          opt("session-80", ["B", "v1", "Typed `DeliveryAttempt` audit table + dead-letter status transition.", "Persists each retry timestamp and HTTP status in SQLite.", "+158 / -22 (5 files)", "pytest 29/29 · pyright ok", 74_100, 360]),
          opt("session-81", ["C", "v2", "Structured JSONL attempt events + clean dead-letter state after `max_attempts`.", "Emits `{ attempt, delay_ms, status_code }` to stream log and moves exhausted deliveries to dead-letter queue.", "+88 / -15 (3 files)", "pytest 25/25 · pyright ok", 51_300, 245]),
        ],
      },
    ],
  },
  {
    id: "bt-3",
    title: "Migration lock safety audit",
    taskPrompt: "Verify SQLite WAL migration runner handles concurrent startup without SQLITE_BUSY failures.",
    projectId: "nightdokk",
    createdAt: TODAY,
    totalRounds: 4,
    status: "running",
    variants: [
      { kind: "job", id: "v1", label: "Variant 1", model: "claude-sonnet", effort: "medium", agent: "verifier", skills: ["test-suite"], limits: { maxMinutes: 15, maxTokens: 70_000 } },
      { kind: "job", id: "v2", label: "Variant 2", model: "claude-sonnet", effort: "high", agent: "verifier", skills: ["test-suite"], limits: { maxMinutes: 15, maxTokens: 70_000 } },
    ],
    rounds: [
      {
        roundNumber: 1,
        prompt: "Round 1 — Concurrent startup lock test",
        status: "done",
        pickedOption: null,
        options: [
          opt("session-82", ["A", "v1", "Added `BEGIN IMMEDIATE` + 5s `busy_timeout` with 4-thread startup test.", "Verified zero `OperationalError: database is locked` across 4 concurrent processes.", "+82 / -14 (2 files)", "pytest 22/22", 44_200, 210]),
          opt("session-83", ["B", "v2", "File-level advisory lock around migration runner plus WAL mode assertion.", "Guards migration sequence with `fcntl.flock` and validates `PRAGMA journal_mode`.", "+69 / -11 (2 files)", "pytest 20/20", 41_800, 195]),
        ],
      },
      {
        roundNumber: 2,
        prompt: "Round 2 — Partial failure rollback",
        status: "done",
        pickedOption: null,
        options: [
          opt("session-84", ["A", "v2", "Wraps each SQL file in explicit savepoint and verifies schema_migrations stays clean.", "Simulated mid-file syntax failure; confirmed atomic rollback.", "+74 / -9 (2 files)", "pytest 21/21", 43_100, 205]),
          opt("session-85", ["B", "v1", "Atomic transaction per migration with checksum drift detection.", "Stores SHA-256 of applied migrations and raises clear error on mismatch.", "+96 / -12 (3 files)", "pytest 24/24", 48_900, 230]),
        ],
      },
      { roundNumber: 3, prompt: "Round 3 — Read-only DB error handling", status: "running", pickedOption: null, options: [] },
      { roundNumber: 4, prompt: "Round 4 — Online backup during migration", status: "running", pickedOption: null, options: [] },
    ],
  },
];
