import { z } from 'zod';
import { InvalidValueError, NotFoundError } from '../core/errors.ts';
import { InvalidDataError } from '../core/model.ts';
import type { SnapshotRepositoryPort } from '../core/repositories.ts';
import type { OrchestratorRun } from '../core/run.ts';
import { parseProfile, type RunProfile, WORK_STEP } from '../core/runProfile.ts';

export class ProfileUnreadableError extends InvalidValueError {
  override readonly name = 'ProfileUnreadableError';
  readonly error: string;
  constructor(cause: Error) {
    const error = inOneLine(cause);
    super(`The run's stored profile could not be read: ${error}`, { cause });
    this.error = error;
  }
}

function inOneLine(cause: Error): string {
  if (!(cause instanceof InvalidDataError)) return cause.message;
  if (!(cause.cause instanceof z.ZodError)) return cause.message.replace(/\s*\n\s*/g, ' ');
  return cause.cause.issues.map(({ path, message }) => [...path.map(String), message].join(': ')).join('; ');
}

export function readProfile(snapshots: SnapshotRepositoryPort, run: OrchestratorRun): RunProfile {
  try {
    const { payload_json } = snapshots.getSnapshot(run.snapshot_id);
    return parseProfile(payload_json, run.current_step_id || WORK_STEP);
  } catch (error) {
    if (error instanceof NotFoundError || error instanceof InvalidValueError) throw new ProfileUnreadableError(error);
    throw error;
  }
}
