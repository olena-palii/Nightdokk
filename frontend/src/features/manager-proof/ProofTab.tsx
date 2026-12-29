import { useLayoutEffect, useRef } from 'react';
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
  const [kept, toggleOnly] = useKeptChoice(`${manager.id}-proof`, STATE_IDS);
  const linked = manager.proofs.find((proof) => proof.id === proofId);
  const only = linked && kept !== linked.state ? null : kept;
  useLayoutEffect(() => {
    if (proofId) list.current?.querySelector(`#${CSS.escape(proofId)}`)?.scrollIntoView({ block: 'start' });
  }, [proofId]);
  if (manager.proofs.length === 0) return <EmptyState>No proof yet.</EmptyState>;
  const shown = reviewFirst(manager.proofs).filter((proof) => only === null || proof.state === only);
  return (
    <div ref={list} className="space-y-4">
      <FilterChips options={STATE_FILTERS} only={only} onToggle={toggleOnly} />
      {shown.length === 0 ? <EmptyState>Nothing of this kind yet.</EmptyState> : null}
      {shown.map((proof) => (
        <ProofCard key={proof.id} proof={proof} onAccept={() => acceptProof(manager.id, proof.id)} />
      ))}
    </div>
  );
}
