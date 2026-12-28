import { StateIcon } from '@/features/row-parts/StateIcon';
import { StateMark } from '@/ui';

export type CriterionState = 'done' | 'review_ready' | 'not_started';

const LABELS: Record<CriterionState, string> = { done: 'Done:', review_ready: 'Ready for your review:', not_started: 'Not done:' };

export function CriterionMark({ state }: { state: CriterionState }) {
  return (
    <span className="state-color flex h-lh w-[17px] shrink-0 items-center justify-center" data-phase={state}>
      {state === 'review_ready' ? <StateIcon state={state} /> : <StateMark state={state} />}
      <span className="sr-only">{LABELS[state]}</span>
    </span>
  );
}
