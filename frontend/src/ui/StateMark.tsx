import { SOFT_MARKS } from './softShapes';
import type { StageBoxState } from './stageStates';

const PATHS: Record<StageBoxState, string> = {
  not_started: 'M0 4.5h3v3H0zM4.5 4.5h3v3h-3zM9 4.5h3v3H9z',
  working: 'M2 0l9 6-9 6z',
  needs_you: 'M6 0l6 6-6 6-6-6z',
  review_ready: 'M0 0h12v12H0zM3 3v6h6V3z',
  waiting: 'M2 0h3v12H2zM7 0h3v12H7z',
  paused: 'M2 0h3v12H2zM7 0h3v12H7z',
  failed: 'M0 2l2-2 4 4 4-4 2 2-4 4 4 4-2 2-4-4-4 4-2-2 4-4z',
  done: 'M0 6.5l2.2-2.3 2.4 2.5L9.8 1.5 12 3.700 4.600 11z',
  skipped: 'M0 5h12v2H0z',
  cancelled: 'M0 0h12v12H0zM2 2v8h8V2z',
};

export function ReturnMark() {
  return (
    <svg className="return-mark" width={10} height={10} viewBox="0 0 10 10" aria-hidden="true">
      <path className="shape-sharp" fill="currentColor" d="M4 0v2.5h6V9H8V4.5H4V7L0 3.5z" />
      <path className="shape-soft soft-stroke" d="M3.4 1.2L1 3.6 3.4 6M1.2 3.6h5.2a2.4 2.4 0 0 1 0 4.8H4.6" />
    </svg>
  );
}

export function StateMark({ state, size = 12 }: { state: StageBoxState; size?: number }) {
  return (
    <svg className="state-mark" width={size} height={size} viewBox="0 0 12 12" aria-hidden="true">
      <path className="shape-sharp" fill="currentColor" fillRule="evenodd" d={PATHS[state]} />
      <path className="shape-soft soft-stroke" data-filled={state === 'working' || undefined} d={SOFT_MARKS[state]} />
    </svg>
  );
}
