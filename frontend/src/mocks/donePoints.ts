import type { DonePoint, PointProof, ProofEvidence } from '@/domain/types';

type Extra = Pick<DonePoint, 'design'> & Pick<PointProof, 'log'>;

const proven = (text: string, claim: string, evidence: ProofEvidence, { design, log }: Extra = {}): DonePoint => ({
  text,
  ...(design ? { design } : {}),
  proof: { claim, evidence, ...(log ? { log } : {}) },
});

export const tested = (text: string, claim: string, name: string, extra?: Extra) => proven(text, claim, { kind: 'test', name }, extra);

export const pictured = (text: string, claim: string, screen: 'table' | 'dialog' | 'chart' | 'settings', extra?: Extra) =>
  proven(text, claim, { kind: 'pictures', screen }, extra);

type Cells = Omit<Extract<ProofEvidence, { kind: 'table' }>, 'kind'>;

export const tabled = (text: string, claim: string, cells: Cells, extra?: Extra) => proven(text, claim, { kind: 'table', ...cells }, extra);

export const placed = (text: string, claim: string, place: { file: string; text: string; was?: string }, extra?: Extra) =>
  proven(text, claim, { kind: 'place', ...place }, extra);

export const unproven = (text: string, why?: string, design?: string): DonePoint => ({
  text,
  ...(design ? { design } : {}),
  proof: null,
  ...(why === undefined ? {} : { why }),
});

export const PAST_POINTS: Readonly<Record<string, DonePoint[]>> = {
  'run-061': [
    tested('A second import of the same file adds no rows', 'A test imports one file twice and compares the rows.', 'adds no rows on a second import', { design: 'design-23', log: true }),
  ],
  'run-064': [tested('Amounts keep every cent', 'A test compares 5 000 amounts with the file.', 'keeps every cent of 5 000 amounts', { design: 'design-23', log: true })],
  'run-070': [
    tested('Every refund points to its purchase', 'Partial refunds match their purchase too.', 'matches partial refunds with their purchase', { log: true }),
  ],
  'run-082': [
    tabled(
      'A file with 10,000 rows does not freeze the page',
      'The page stays usable while a large statement imports.',
      { columns: ['Rows', 'Import', 'Longest pause'], rows: [['10,000', '0.8 s', '6 ms'], ['40,000', '3.1 s', '18 ms']] },
      { design: 'design-28', log: true },
    ),
  ],
};
