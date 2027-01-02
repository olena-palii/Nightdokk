import { tabled, tested } from './donePoints';
import type { Run } from "@/domain/types";
import { planArtifact } from "@/domain/planning";
import { createRun } from "./createRun";
import { REPORT_ARTIFACTS } from "./runArtifacts";

export const CONFLICT_RUNS: Run[] = [
  createRun({
    id: "run-115",
    projectId: "grand-capital",
    title: "Show account names in the transfer list",
    model: "claude-sonnet", modelVersion: "5.6", effort: "medium",
    status: { state: "completed" },
    stage: "review",
    skippedStages: [],
    now: "main changed the same lines after the checks passed",
    branch: "feat/transfer-account-names",
    events: [{ atMin: 22, kind: "pr", label: "PR #221 opened" }],
    budget: { tokens: 3_000_000, minutes: 180 },
    proof: {
      reproduce: null,
      verify: {
        checked: ["Both account names appear in every row"],
        notChecked: ["Names longer than 60 characters"],
        skipped: [],
      },
    },
    commits: [{ sha: "d02b7fe", message: "feat: show account names in transfers" }],
    files: [{ path: "src/transfers/TransferList.tsx", added: 31, removed: 8, uncommitted: false }],
    artifacts: [
      planArtifact([
        "Resolve source and destination account names for each transfer.",
        "Compare four layouts with long account names.",
        "Verify the selected layout on a narrow screen and capture the result.",
      ]),
      ...REPORT_ARTIFACTS,
    ],
    steps: [
      { id: "s1", stage: "work", label: "Add account names", model: "claude-sonnet", modelVersion: "5.6", effort: "medium", agent: "coder", state: "done", attempts: 1, minutes: 24, tokens: 67_000, costUsd: 0.28 },
    ],
    updatedMinAgo: 6,
    elapsedSec: 1440,
    contextPercent: 24,
    pr: {
      number: 221,
      title: "Show account names in the transfer list",
      state: "open",
      checks: { passed: 14, failed: 0, pending: 0 },
      review: "awaiting_you",
      conflict: true,
      unresolvedComments: 0,
      unavailableReason: null,
    },
    review: {
      summary: "Every transfer now shows the names of both accounts instead of their numbers.",
      criteria: [
        tabled('Transfers show the names of both accounts, or the IBAN when there is no name', 'The list shows names instead of IBANs. 14 of 14 test transfers.', { columns: ['Title', 'Before', 'After'], rows: [['Rent', 'DE44 … 49 31', 'Main account'], ['Savings', 'DE44 … 49 32', 'Savings'], ['Refund', 'FR76 … 78 90', 'Card account']] }, { design: 'design-28' }),
      ],
      blocks: [
        {
          kind: "text",
          title: "One decision before merge",
          body: "The current list uses a compact row. Which layout makes it easiest to check the destination account? The preview uses sample account names.",
        },
        {
          kind: "choices",
          title: "Choose a transfer layout",
          selected: null,
          options: {
            A: { label: "Compact list", preview: { kind: "capture", screen: "table" } },
            B: { label: "Transfer details", preview: { kind: "page", heading: "Savings → Checking", detail: "€240.00 · Today", action: "View transfer" } },
            C: { label: "Confirmation dialog", preview: { kind: "capture", screen: "dialog" } },
            D: { label: "Amount first", preview: { kind: "page", heading: "€240.00", detail: "From Savings to Checking", action: "Open receipt" } },
          },
        },
        { kind: "criteria" },
      ],
    },
  }),
  createRun({
    id: "run-116",
    projectId: "grand-capital",
    title: "Sort accounts by last activity",
    model: "claude-sonnet", modelVersion: "5.6", effort: "medium",
    status: { state: "completed" },
    stage: "review",
    skippedStages: ["review"],
    now: "The conflict is resolved and every check passed again",
    branch: "feat/account-order",
    events: [{ atMin: 18, kind: "pr", label: "PR #223 opened" }],
    loops: [{ from: "review", to: "work", reason: "Merge main and resolve the conflict", atMin: 21, byOwner: true }],
    budget: { tokens: 3_000_000, minutes: 180 },
    commits: [
      { sha: "a90c4e1", message: "feat: sort accounts by last activity" },
      { sha: "3fd7b52", message: "merge: main into feat/account-order" },
    ],
    files: [{ path: "src/accounts/AccountList.tsx", added: 24, removed: 6, uncommitted: false }],
    artifacts: [
      planArtifact([
        "Read the date of the last transaction of each account.",
        "Sort the account list by that date, newest first.",
        "Verify the order for accounts without transactions.",
      ]),
      ...REPORT_ARTIFACTS,
    ],
    steps: [
      { id: "s1", stage: "work", label: "Sort the account list", model: "claude-sonnet", modelVersion: "5.6", effort: "medium", agent: "coder", state: "done", attempts: 2, minutes: 27, tokens: 58_000, costUsd: 0.24 },
    ],
    updatedMinAgo: 9,
    elapsedSec: 1620,
    contextPercent: 21,
    pr: {
      number: 223,
      title: "Sort accounts by last activity",
      state: "open",
      checks: { passed: 14, failed: 0, pending: 0 },
      review: "awaiting_you",
      conflict: false,
      unresolvedComments: 0,
      unavailableReason: null,
    },
    review: {
      summary: "The account list shows the most recently used account first. Accounts without transactions come last.",
      criteria: [
        tested('The account with the newest transaction is first', 'Accounts are sorted by their last transaction.', 'puts the account with the newest transaction first'),
      ],
      blocks: [
        {
          kind: "text",
          title: "Changed since your review",
          body: "`main` added an account filter to the same lines of `AccountList.tsx`.\n\n- The list is filtered first and then sorted.\n- One new test covers a filtered list.\n\nNothing else changed. Every check passed again.",
        },
        { kind: "criteria" },
      ],
    },
  }),
];
