import type { ManagerProof } from '@/domain/proofs';

export const STATEMENT_PROOFS: readonly ManagerProof[] = [
  { id: 'proof-1', title: 'Account names in transfers', refs: 'GC-8, run-115', point: 'Transfers show the names of both accounts, or the IBAN when there is no name' },
  { id: 'proof-2', title: 'Refunds match purchases', refs: 'GC-13, run-070', point: 'Every refund points to its purchase' },
  { id: 'proof-3', title: 'Large statement', refs: 'GC-12, run-082', point: 'A file with 10,000 rows does not freeze the page' },
  { id: 'proof-4', title: 'Totals match the bank', refs: 'GC-15', point: 'Totals match the bank\'s totals to the cent' },
  { id: 'proof-5', title: 'Mixed currencies', refs: 'GC-5, run-103', point: 'A row with two currencies is rejected with its row number' },
];
