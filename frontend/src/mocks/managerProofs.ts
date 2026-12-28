import type { Proof } from "@/domain/proofs";

const TRANSFERS = [
  ["13 Dec", "Rent", "DE44 5001 0517 5407 3249 31", "Main account", "- 850.00"],
  ["11 Dec", "Savings", "DE44 5001 0517 5407 3249 32", "Savings", "- 200.00"],
  ["9 Dec", "Salary", "GB29 NWBK 6016 1331 9268 19", "Main account", "+ 3 200.00"],
  ["6 Dec", "Refund", "FR76 3000 6000 0112 3456 7890", "Card account", "+ 42.10"],
] as const;

export const STATEMENT_PROOFS: readonly Proof[] = [
  {
    id: "proof-1", title: "Account names in transfers", refs: "GC-8, run-115", state: "review",
    claim: "The transfer list shows account names instead of IBANs. 14 of 14 test transfers.",
    evidence: {
      kind: "comparison", title: "Transfers", columns: ["Date", "Title", "Account", "Amount"],
      before: TRANSFERS.map(([date, title, iban, , amount]) => [date, title, iban, amount]),
      after: TRANSFERS.map(([date, title, , account, amount]) => [date, title, account, amount]),
    },
  },
  {
    id: "proof-2", title: "Refunds match purchases", refs: "GC-13, run-070", state: "proven",
    claim: "Every refund in the test statement points to its purchase, partial refunds too.",
    evidence: { kind: "command", output: "$ npm run test -- refunds\n\n PASS  refunds/match.test.ts (9 tests)\n PASS  refunds/partial.test.ts (4 tests)\n\n 13 passed, 0 failed" },
  },
  {
    id: "proof-3", title: "Large statement", refs: "GC-12, run-082", state: "proven",
    claim: "A statement with 40 000 rows imports while the page stays usable.",
    evidence: { kind: "command", output: "$ npm run bench -- statement-worker\n\n rows          40000\n import        3.1 s\n longest block 18 ms" },
  },
  {
    id: "proof-4", title: "Totals match the bank", refs: "GC-15", state: "missing",
    claim: "Totals in all three currencies equal the totals of the bank to the cent.",
    evidence: null,
  },
  {
    id: "proof-5", title: "Mixed currencies", refs: "GC-5, run-103", state: "review",
    claim: "A row with two currencies is rejected, and the message names its row number.",
    evidence: { kind: "command", output: "$ npm run test -- mixed-currency\n\n PASS  import/mixedCurrency.test.ts (6 tests)\n\n 6 passed, 0 failed" },
  },
];
