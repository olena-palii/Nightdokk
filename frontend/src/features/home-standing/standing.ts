import type { Run } from '@/domain/types';

export const STANDINGS = ['running', 'queued', 'paused', 'failed'] as const;

export type Standing = (typeof STANDINGS)[number];

const STANDING_OF: Partial<Record<Run['status']['state'], Standing>> = {
  provisioning: 'running',
  running: 'running',
  queued: 'queued',
  paused_limit: 'paused',
  paused_user: 'paused',
  failed: 'failed',
};

export const isChecked = ({ status, pr }: Run) =>
  status.state === 'completed' && (pr?.state === 'open' || pr?.state === 'draft') && pr.review !== 'awaiting_you';

const waitsForSignIn = ({ status }: Run) => status.state === 'waiting_input' && status.reason === 'auth';

export function standingOf(run: Run): Standing | undefined {
  if (waitsForSignIn(run)) return 'paused';
  return isChecked(run) ? 'running' : STANDING_OF[run.status.state];
}
