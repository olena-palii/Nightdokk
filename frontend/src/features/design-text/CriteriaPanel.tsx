import { ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { isClosed, proofOf, type Design } from '@/domain/designs';
import { criteriaOf, textOf } from '@/domain/designText';
import type { Proof } from '@/domain/proofs';
import { Part } from '@/features/page-part/Part';
import { CriterionMark, type CriterionState } from '@/features/proof-card/CriterionMark';
import { ProofCard } from '@/features/proof-card/ProofCard';
import { useDesignsStore } from '@/store/designs';
import { cx, focusRing, Panel } from '@/ui';

const MARKS: Record<Proof['state'], CriterionState> = { proven: 'done', review: 'review_ready', missing: 'not_started' };
const line = 'flex w-full items-start gap-2.5 py-1 text-left text-style-body';

function CriterionWithProof({ design, criterion, proof }: { design: Design; criterion: string; proof: Proof }) {
  const { acceptProof } = useDesignsStore();
  const [open, setOpen] = useState(proof.state === 'review');
  return (
    <li className={cx(open && 'pb-3')}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={cx(line, 'cursor-pointer rounded-control hover:bg-hover', focusRing)}>
        <CriterionMark state={MARKS[proof.state]} />
        <span className="min-w-0 flex-1">{criterion}</span>
        <span className="flex h-lh shrink-0 items-center px-1 text-text-muted">
          <ChevronRight size={16} aria-hidden className={cx('transition-transform', open && 'rotate-90')} />
        </span>
      </button>
      {open ? (
        <div className="mt-2">
          <ProofCard proof={proof} headingLevel={3} onAccept={isClosed(design) ? null : () => acceptProof(design.id, proof.id)} />
        </div>
      ) : null}
    </li>
  );
}

function Criterion({ design, criterion }: { design: Design; criterion: string }) {
  const proof = proofOf(design, criterion);
  if (proof) return <CriterionWithProof design={design} criterion={criterion} proof={proof} />;
  return (
    <li className={line}>
      <CriterionMark state="not_started" />
      <span className="min-w-0 flex-1">{criterion}</span>
    </li>
  );
}

export function CriteriaPanel({ design }: { design: Design }) {
  const criteria = criteriaOf(textOf(design));
  if (criteria.length === 0) return null;
  return (
    <Panel padding="md">
      <Part title="Acceptance criteria">
        <ul>
          {criteria.map((criterion) => (
            <Criterion key={criterion} design={design} criterion={criterion} />
          ))}
        </ul>
      </Part>
    </Panel>
  );
}
