export const stageBoxStates = [
  'not_started',
  'working',
  'needs_you',
  'review_ready',
  'waiting',
  'paused',
  'failed',
  'done',
  'skipped',
  'cancelled',
] as const;
export type StageBoxState = (typeof stageBoxStates)[number];
