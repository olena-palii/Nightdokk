import { splitReferences } from './references';
import type { Run } from './types';

export type ProofEvidence =
  | {
      kind: 'comparison';
      title: string;
      columns: readonly string[];
      before: readonly (readonly string[])[];
      after: readonly (readonly string[])[];
    }
  | { kind: 'command'; output: string };

export interface Proof {
  id: string;
  title: string;
  refs: string;
  claim: string;
  state: 'proven' | 'review' | 'missing';
  evidence: ProofEvidence | null;
}

export function runsOfProof(proof: Pick<Proof, 'refs'>): string[] {
  return splitReferences(proof.refs).flatMap(({ text }) => (/^(?:run|session)-\d+$/.test(text) ? [text] : []));
}

export function needsMerge({ pr }: Pick<Run, 'pr'>): boolean {
  return pr !== null && pr.review !== 'approved' && pr.state !== 'merged';
}

export function mergeBlocker({ id, pr }: Pick<Run, 'id' | 'pr'>): string | null {
  if (!pr || !needsMerge({ pr })) return null;
  if (pr.conflict) return `${id} has a conflict`;
  if (pr.unavailableReason !== null) return `The pull request of ${id} is unavailable`;
  return pr.state === 'open' && pr.review === 'awaiting_you' ? null : `${id} is not ready to merge`;
}
