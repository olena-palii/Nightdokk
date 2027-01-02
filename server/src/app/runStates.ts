import { change } from '../core/model.ts';
import type { ClockPort } from '../core/providers.ts';
import type { OrchestratorRepositoryPort } from '../core/repositories.ts';
import { OrchestratorRun, type OrchestratorRunState, type WorkflowFailure } from '../core/run.ts';
import { transitionRun } from '../core/runStages.ts';
import type { RunPullRequestsPort } from './runs.ts';
import type { SessionsForRuns } from './sessions.ts';

const OVER: ReadonlySet<OrchestratorRunState> = new Set(['completed', 'cancelled']);

export interface RunStateParts {
  readonly runs: OrchestratorRepositoryPort;
  readonly sessions: Pick<SessionsForRuns, 'archiveSteps'>;
  readonly pullRequests: Pick<RunPullRequestsPort, 'stopMerge'>;
  readonly clock: ClockPort;
}

export interface NewRunState {
  readonly state: OrchestratorRunState;
  readonly step_id: string | null;
  readonly failure?: WorkflowFailure | null;
}

export class RunStates {
  readonly #parts: RunStateParts;

  constructor(parts: RunStateParts) {
    this.#parts = parts;
  }

  change(run: OrchestratorRun, { state, step_id, failure = null }: NewRunState): OrchestratorRun {
    const { runs, sessions, pullRequests, clock } = this.#parts;
    const updated = change(OrchestratorRun, run, {
      state: transitionRun(run.state, state),
      current_step_id: step_id,
      failure,
      updated_at: clock.now(),
    });
    if (!OVER.has(state)) {
      runs.updateRun(updated);
      return updated;
    }
    const steps = runs.stepSessions(run.id).map(({ id }) => id);
    sessions.archiveSteps(steps, () => {
      if (state === 'cancelled') pullRequests.stopMerge(run.id);
      runs.updateRun(updated);
    });
    return updated;
  }
}
