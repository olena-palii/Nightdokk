import type { z } from 'zod';
import { InvalidValueError } from './errors.ts';
import { Id } from './ids.ts';
import { create, model } from './model.ts';
import type { OrchestratorRun } from './run.ts';
import type { Session } from './session.ts';

export const OpenApproval = model({ session_id: Id });
export type OpenApproval = z.infer<typeof OpenApproval>;

export class ApprovalNotCurrentError extends InvalidValueError {
  override readonly name = 'ApprovalNotCurrentError';
}

export class ApprovalNotAppliedError extends InvalidValueError {
  override readonly name = 'ApprovalNotAppliedError';
}

export function openApproval(run: OrchestratorRun, steps: readonly Session[]): OpenApproval | null {
  const latest = steps.at(-1);
  return run.state !== 'waiting_input' || latest === undefined ? null : create(OpenApproval, { session_id: latest.id });
}

export function requireOpenApproval(run: OrchestratorRun, steps: readonly Session[], sessionId: string): void {
  const approval = openApproval(run, steps);
  if (approval === null) throw new InvalidValueError('Orchestrator run is not waiting for approval');
  if (approval.session_id !== sessionId) {
    throw new ApprovalNotCurrentError('The run moved on, and newer work waits for your review');
  }
}

export function requireMoved(run: OrchestratorRun): void {
  if (run.state === 'waiting_input') {
    throw new ApprovalNotAppliedError('The run could not move on yet, so approve it again');
  }
}
