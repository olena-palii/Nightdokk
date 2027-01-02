import { proofOf, type Design } from '@/domain/designs';
import { criteriaOf, textOf } from '@/domain/designText';
import type { ProofState } from '@/domain/proofs';
import { LinkedText } from '@/features/linked-text/LinkedText';
import { Part } from '@/features/page-part/Part';
import { CriterionMark, type CriterionState } from '@/features/proof-card/CriterionMark';
import { NotProven } from '@/features/proof-card/NotProven';
import { ProofBody } from '@/features/proof-card/ProofBody';
import { ProofStateBadge } from '@/features/proof-card/ProofStateBadge';
import { useRunsStore } from '@/store/runs';
import { Panel } from '@/ui';

const MARKS: Record<ProofState, CriterionState> = { proven: 'done', review: 'review_ready', missing: 'not_started' };

function Point({ design, point }: { design: Design; point: string }) {
  const { runs } = useRunsStore();
  const found = proofOf(design, point, runs);
  const proof = found?.point.proof;
  return (
    <li className="flex items-start gap-2.5">
      <CriterionMark state={found ? MARKS[found.state] : 'not_started'} />
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-style-body">{point}</p>
        {found && proof ? <ProofBody proof={proof} title={point} runId={found.run.id} /> : null}
        {found && !proof ? <NotProven why={found.point.why} /> : null}
        {found ? (
          <p className="flex flex-wrap items-center gap-2 text-style-body text-text-muted">
            <span>
              From <LinkedText>{found.run.id}</LinkedText>
            </span>
            {proof ? <ProofStateBadge state={found.state} /> : null}
          </p>
        ) : null}
      </div>
    </li>
  );
}

export function DoneWhenPanel({ design }: { design: Design }) {
  const points = criteriaOf(textOf(design));
  if (points.length === 0) return null;
  return (
    <Panel padding="md">
      <Part title="Done when">
        <ul className="space-y-5">
          {points.map((point) => (
            <Point key={point} design={design} point={point} />
          ))}
        </ul>
      </Part>
    </Panel>
  );
}
