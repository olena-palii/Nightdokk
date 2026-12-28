import { mergeBlocker, runsOfProof, type Proof } from '@/domain/proofs';
import type { Run } from '@/domain/types';
import { LinkedText } from '@/features/linked-text/LinkedText';
import { useRunsStore } from '@/store/runs';
import { Badge, Button, Panel, TONE_BLOCKS } from '@/ui';
import { Evidence } from './Evidence';
import { PROOF_STATES } from './proofStates';

interface ProofCardProps {
  proof: Proof;
  onAccept: (() => void) | null;
  headingLevel?: 2 | 3;
}

function nothingToMerge(behind: readonly Run[]): string {
  if (behind.length === 0) return 'No code to merge';
  const early = behind.find((run) => !run.pr);
  return early ? `${early.id} has no pull request yet` : 'Already merged';
}

function AcceptProof({ proof, onAccept }: { proof: Proof; onAccept: () => void }) {
  const { runs, decidePr } = useRunsStore();
  const refs = runsOfProof(proof);
  const behind = runs.filter((run) => refs.includes(run.id));
  const blocker = behind.map(mergeBlocker).find((reason) => reason !== null);
  if (blocker) return <span className="text-style-caption">{blocker}</span>;
  const unmerged = behind.filter((run) => run.pr && run.pr.review !== 'approved');
  const accept = () => {
    for (const run of unmerged) decidePr(run.id, { kind: 'approved' });
    onAccept();
  };
  return (
    <>
      {unmerged.length === 0 ? <span className="text-style-caption">{nothingToMerge(behind)}</span> : null}
      <Button size="sm" variant="success" aria-label={`Accept ${proof.id}`} onClick={accept}>
        {unmerged.length > 0 ? 'Accept and merge' : 'Accept'}
      </Button>
    </>
  );
}

export function ProofCard({ proof, onAccept, headingLevel = 2 }: ProofCardProps) {
  const Heading = headingLevel === 2 ? 'h2' : 'h3';
  const { label, tone } = PROOF_STATES[proof.state];
  return (
    <Panel as="section" padding="md" id={proof.id} aria-label={proof.title} className="scroll-mt-4 space-y-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-style-code text-text-muted">{proof.id}</span>
        <Heading className="text-style-heading">{proof.title}</Heading>
        <span className="text-style-caption">
          <LinkedText>{proof.refs}</LinkedText>
        </span>
        <span className="ml-auto inline-flex flex-wrap items-center justify-end gap-2">
          <Badge tone={tone} className={TONE_BLOCKS[tone]}>
            {label}
          </Badge>
          {proof.state === 'review' && onAccept ? <AcceptProof proof={proof} onAccept={onAccept} /> : null}
        </span>
      </div>
      <p className="text-style-body">{proof.claim}</p>
      {proof.evidence ? <Evidence evidence={proof.evidence} /> : null}
    </Panel>
  );
}
