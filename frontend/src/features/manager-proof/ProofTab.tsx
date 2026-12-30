import { useLayoutEffect, useRef, useState } from 'react';
import { reviewFirst, type Manager } from '@/domain/managers';
import type { Proof } from '@/domain/proofs';
import { ProofCard } from '@/features/proof-card/ProofCard';
import { PROOF_STATES } from '@/features/proof-card/proofStates';
import { useManagersStore } from '@/store/managers';
import { EmptyState, FilterChips, useKeptChoice } from '@/ui';

const STATE_IDS = Object.keys(PROOF_STATES) as Proof['state'][];
const STATE_FILTERS = STATE_IDS.map((id) => ({ id, ...PROOF_STATES[id] }));

export function ProofTab({ manager, proofId }: { manager: Manager; proofId?: string }) {
  const { acceptProof } = useManagersStore();
  const list = useRef<HTMLDivElement>(null);
  const [kept, setKept] = useKeptChoice(`${manager.id}-proof`, STATE_IDS);
  const [filteredAt, setFilteredAt] = useState<string>();
  const only = proofId && filteredAt !== proofId ? null : kept;
  const filter = (state: Proof['state'] | null) => {
    setKept(state);
    setFilteredAt(proofId);
  };
  useLayoutEffect(() => {
    if (proofId) list.current?.querySelector(`#${CSS.escape(proofId)}`)?.scrollIntoView({ block: 'start' });
  }, [proofId]);
  if (manager.proofs.length === 0) return <EmptyState>No proof yet.</EmptyState>;
  const shown = reviewFirst(manager.proofs).filter((proof) => only === null || proof.state === only);
  return (
    <div ref={list} className="space-y-4">
      <FilterChips options={STATE_FILTERS} only={only} onChange={filter} />
      {shown.length === 0 ? <EmptyState>Nothing of this kind yet.</EmptyState> : null}
      {shown.map((proof) => (
        <ProofCard key={proof.id} proof={proof} onAccept={manager.archivedOn ? null : () => acceptProof(manager.id, proof.id)} />
      ))}
    </div>
  );
}
