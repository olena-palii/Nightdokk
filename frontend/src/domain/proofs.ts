import { isReadyForYou } from './attention';
import { splitReferences } from './references';
import type { DonePoint, Run } from './types';

export const MAX_TABLE_ROWS = 10;

export const NO_REASON = 'Not proven, no reason given';

export interface ManagerProof {
  id: string;
  title: string;
  refs: string;
  point: string;
}

export type ProofState = 'proven' | 'review' | 'missing';

export interface RunPoint {
  run: Run;
  point: DonePoint;
  state: ProofState;
}

export function runsOfProof(proof: Pick<ManagerProof, 'refs'>): string[] {
  return splitReferences(proof.refs).flatMap(({ text }) => (/^(?:run|session)-\d+$/.test(text) ? [text] : []));
}

export function isAccepted(run: Run): boolean {
  if (run.pr) return run.pr.state === 'merged' || run.pr.review === 'approved';
  return run.status.state === 'completed' && !isReadyForYou(run);
}

const numberOf = ({ id }: Run) => Number(id.replace(/\D/g, ''));

export function runPoint(runs: readonly Run[], matches: (point: DonePoint, run: Run) => boolean): RunPoint | null {
  const found = [...runs]
    .sort((a, b) => numberOf(b) - numberOf(a))
    .flatMap((run) => run.review.criteria.filter((point) => matches(point, run)).map((point) => ({ run, point })));
  const last = found[0];
  if (!last) return null;
  const state = !last.point.proof ? 'missing' : isAccepted(last.run) ? 'proven' : 'review';
  return { ...last, state };
}

export interface ShownProof extends ManagerProof {
  state: ProofState;
  found: RunPoint | null;
}

export function shownProofs(proofs: readonly ManagerProof[], runs: readonly Run[]): ShownProof[] {
  return proofs.map((proof) => {
    const named = runsOfProof(proof);
    const found = runPoint(runs, (point, run) => named.includes(run.id) && point.text === proof.point);
    return { ...proof, found, state: found?.state ?? 'missing' };
  });
}
