import type { ReactNode } from 'react';
import { stageTrack } from '@/domain/stages';
import type { Run, StageId } from '@/domain/types';
import { STAGE_BOX_LABELS, Panel } from '@/ui';

function ProofList({ title, items }: { title: string; items: readonly string[] }) {
  if (items.length === 0) return null;
  return (
    <div>
      <dt className="text-style-caption">{title}</dt>
      <dd>
        <ul className="list-disc space-y-0.5 pl-5 text-style-body">
          {items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </dd>
    </div>
  );
}

export function RunProof({ run }: { run: Run }) {
  const boxes = new Map(stageTrack(run).map((box) => [box.id, box]));
  const { reproduce, verify } = run.proof;

  const proofs: (false | null | undefined | { stage: StageId; title: string; content: ReactNode })[] = [
    reproduce && {
      stage: 'work' as const,
      title: 'Reproduce',
      content: (
        <dl className="space-y-1.5">
          <div>
            <dt className="text-style-caption">Command</dt>
            <dd className="text-style-code break-all">{reproduce.command}</dd>
          </div>
          <div>
            <dt className="text-style-caption">Expected</dt>
            <dd className="text-style-body">{reproduce.expected}</dd>
          </div>
          <div>
            <dt className="text-style-caption">Actual</dt>
            <dd className="text-style-body">{reproduce.actual}</dd>
          </div>
        </dl>
      ),
    },
    {
      stage: 'work' as const,
      title: 'Change',
      content:
        run.commits.length > 0 ? (
          <p className="text-style-body">
            {run.commits.length} {run.commits.length === 1 ? 'commit' : 'commits'}, latest{' '}
            <span className="text-style-code">{run.commits.at(-1)?.sha}</span>
          </p>
        ) : null,
    },
    {
      stage: 'verify',
      title: 'Verify',
      content: verify ? (
        <dl className="space-y-1.5">
          <ProofList title="Checked" items={verify.checked} />
          <ProofList title="Not checked" items={verify.notChecked} />
          <ProofList title="Skipped" items={verify.skipped} />
        </dl>
      ) : null,
    },
    {
      stage: 'ci',
      title: 'CI',
      content:
        run.pr && !run.pr.unavailableReason ? (
          <p className="text-style-body">
            {run.pr.checks.passed} passed, {run.pr.checks.failed} failed, {run.pr.checks.pending} pending
          </p>
        ) : null,
    },
  ];

  return (
    <section aria-label="Stage proof">
      <h3 className="mb-2 text-style-overline">Proof</h3>
      <Panel as="ul" className="divide-y divide-divider bg-transparent">
        {proofs
          .filter((proof) => !!proof)
          .map(({ stage, title, content }) => {
            const state = boxes.get(stage)?.state ?? 'not_started';
            const reached = state !== 'not_started' && state !== 'skipped';
            return (
              <li key={title} className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-3 px-3 py-2">
                <span className="text-style-label text-heading">{title}</span>
                {reached && content ? (
                  content
                ) : (
                  <span className="text-style-caption first-letter:uppercase">
                    {state === 'done' ? 'no proof recorded' : STAGE_BOX_LABELS[state]}
                  </span>
                )}
              </li>
            );
          })}
      </Panel>
    </section>
  );
}
