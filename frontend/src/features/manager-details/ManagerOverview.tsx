import { DesignStateIcon } from '@/features/design-parts/DesignStateIcon';
import { useDesignState } from '@/features/design-parts/useDesignState';
import { useDesignManager } from '@/features/design-parts/useDesignManager';
import { RecordLink } from '@/features/linked-text/RecordLink';
import { useDesignsStore } from '@/store/designs';
import { criterionDone, type DoneCriterion, type Manager } from '@/domain/managers';
import type { ShownProof } from '@/domain/proofs';
import { useShownProofs } from '@/features/proof-card/useShownProofs';
import { CriterionMark, type CriterionState } from '@/features/proof-card/CriterionMark';
import { RecordText } from '@/features/record-text/RecordText';
import { Part } from '@/features/page-part/Part';
import { WakesUpFor } from '@/features/wakes-up-for/WakesUpFor';

function criterionState(criterion: DoneCriterion, proofs: readonly ShownProof[]): CriterionState {
  if (criterionDone(criterion, proofs)) return 'done';
  return proofs.some(({ id, state }) => id === criterion.proofId && state === 'review') ? 'review_ready' : 'not_started';
}

function OutOfScope({ items }: { items: Manager['outOfScope'] }) {
  return (
    <Part title="Out of scope">
      <ul className="list-disc space-y-1 pl-5 text-style-body">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </Part>
  );
}

function ManagerDesigns({ manager }: { manager: Manager }) {
  const managerOf = useDesignManager();
  const stateOf = useDesignState();
  const designs = useDesignsStore()
    .designs.filter((design) => managerOf(design)?.id === manager.id)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  if (designs.length === 0) return null;
  return (
    <Part title="Designs">
      <ul className="space-y-1.5">
        {designs.map((design) => (
          <li key={design.id} className="flex items-start gap-2.5 text-style-body">
            <span className="mt-0.5 flex">
              <DesignStateIcon state={stateOf(design)} />
            </span>
            <RecordLink to={{ page: 'designs', designId: design.id }}>{design.title}</RecordLink>
          </li>
        ))}
      </ul>
    </Part>
  );
}

export function ManagerOverview({ manager }: { manager: Manager }) {
  const proofs = useShownProofs(manager.proofs);
  return (
    <div className="space-y-8">
      <Part title="Goal">
        <p className="text-style-body">{manager.goal}</p>
      </Part>
      <WakesUpFor manager={manager} />
      {manager.criteria.length > 0 ? (
        <Part title="Done when">
          <ul className="space-y-1.5">
            {manager.criteria.map((criterion) => {
              return (
                <li key={criterion.text} className="flex items-start gap-2.5 text-style-body">
                  <CriterionMark state={criterionState(criterion, proofs)} />
                  <span>
                    {criterion.text} {criterion.proofId ? <RecordText manager={manager}>{criterion.proofId}</RecordText> : null}
                  </span>
                </li>
              );
            })}
          </ul>
        </Part>
      ) : null}
      <ManagerDesigns manager={manager} />
      {manager.outOfScope.length > 0 ? <OutOfScope items={manager.outOfScope} /> : null}
    </div>
  );
}
