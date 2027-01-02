import type { ProofState } from '@/domain/proofs';
import { Badge, TONE_BLOCKS } from '@/ui';
import { PROOF_STATES } from './proofStates';

export function ProofStateBadge({ state }: { state: ProofState }) {
  const { label, tone } = PROOF_STATES[state];
  return (
    <Badge tone={tone} outlined={state === 'proven'} className={state === 'proven' ? undefined : TONE_BLOCKS[tone]}>
      {label}
    </Badge>
  );
}
