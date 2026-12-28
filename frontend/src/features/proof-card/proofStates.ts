import type { Proof } from '@/domain/proofs';
import type { StatusTone } from '@/ui';

export const PROOF_STATES: Record<Proof['state'], { label: string; tone: StatusTone }> = {
  review: { label: 'Ready for your review', tone: 'review' },
  proven: { label: 'Proven', tone: 'done' },
  missing: { label: 'No proof yet', tone: 'quiet' },
};
