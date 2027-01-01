import type { ReactNode } from 'react';
import { isReadyForYou, listedSignal, listedStages, listedStatus, listedTrouble, shortId, skippedNotes } from '@/domain/listedRuns';
import type { RunDetail, RunStep } from '@/domain/runDetails';
import { PullRequestChip } from '@/features/pull-request-link/PullRequestChip';
import { HeadFrame } from '@/features/run-head/HeadFrame';

export interface OpenedRunHeadProps {
  run: RunDetail;
  steps: readonly RunStep[];
  level: 1 | 2;
  actions: ReactNode;
}

export function OpenedRunHead({ run, steps, level, actions }: OpenedRunHeadProps) {
  const state = listedSignal(run).label;
  const { number, url } = run.pull_request ?? {};
  const text = isReadyForYou(run) ? skippedNotes(run) : listedStatus(run).text;
  return (
    <HeadFrame
      title={run.title}
      level={level}
      actions={actions}
      meta={
        <>
          <span className="text-style-code text-text-faint" title={run.id}>
            {shortId(run.id)}
          </span>
          {number != null && url != null && (
            <PullRequestChip number={number} href={url} label={`Pull request #${String(number)} on GitHub`} />
          )}
        </>
      }
      progress={{ text: state, stages: { items: listedStages(run) } }}
      trouble={listedTrouble(run, steps)}
      now={text === state || text === '' ? null : text}
    />
  );
}
