import type { ReactNode } from 'react';
import { listedStages, listedStatus, listedTrouble, shortId, shownState } from '@/domain/listedRuns';
import { STATE_LABEL } from '@/domain/orchestratorRuns';
import type { RunDetail, RunStep } from '@/domain/runDetails';
import { HeadFrame } from '@/features/run-head/HeadFrame';

export interface OpenedRunHeadProps {
  run: RunDetail;
  steps: readonly RunStep[];
  level: 1 | 2;
  actions: ReactNode;
}

export function OpenedRunHead({ run, steps, level, actions }: OpenedRunHeadProps) {
  const state = STATE_LABEL[shownState(run)];
  const { text } = listedStatus(run);
  return (
    <HeadFrame
      title={run.title}
      level={level}
      actions={actions}
      meta={
        <span className="text-style-code text-text-faint" title={run.id}>
          {shortId(run.id)}
        </span>
      }
      progress={{ text: state, stages: { items: listedStages(run) } }}
      trouble={listedTrouble(run, steps)}
      now={text === state ? null : text}
    />
  );
}
