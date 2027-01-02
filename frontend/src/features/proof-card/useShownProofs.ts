import { useMemo } from 'react';
import { shownProofs, type ManagerProof, type ShownProof } from '@/domain/proofs';
import { useRunsStore } from '@/store/runs';

export function useShownProofs(proofs: readonly ManagerProof[]): ShownProof[] {
  const { runs } = useRunsStore();
  return useMemo(() => shownProofs(proofs, runs), [proofs, runs]);
}
