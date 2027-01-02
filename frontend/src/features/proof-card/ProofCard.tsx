import type { ShownProof } from '@/domain/proofs';
import { LinkedText } from '@/features/linked-text/LinkedText';
import { Panel } from '@/ui';
import { NotProven } from './NotProven';
import { ProofBody } from './ProofBody';
import { ProofStateBadge } from './ProofStateBadge';

export function ProofCard({ proof }: { proof: ShownProof }) {
  const { found } = proof;
  const shown = found?.point.proof;
  return (
    <Panel as="section" padding="md" id={proof.id} aria-label={proof.title} className="scroll-mt-4 space-y-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-style-code text-text-muted">{proof.id}</span>
        <h2 className="text-style-heading">{proof.title}</h2>
        <span className="text-style-caption">
          <LinkedText>{proof.refs}</LinkedText>
        </span>
        {shown ? (
          <span className="ml-auto">
            <ProofStateBadge state={proof.state} />
          </span>
        ) : null}
      </div>
      {found && shown ? (
        <ProofBody proof={shown} title={proof.point} runId={found.run.id} />
      ) : (
        <NotProven why={found ? found.point.why : `No run has proven: ${proof.point}.`} />
      )}
    </Panel>
  );
}
