import type { ProofState } from '@/domain/proofs';
import type { StatusTone } from '@/ui';

export const PROOF_STATES: Record<ProofState, { label: string; tone: StatusTone }> = {
  review: { label: 'Waits for the manager', tone: 'attention' },
  missing: { label: 'Not proven', tone: 'attention' },
  proven: { label: 'Accepted', tone: 'quiet' },
};
