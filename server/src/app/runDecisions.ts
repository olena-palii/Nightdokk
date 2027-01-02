import { requireMoved, requireOpenApproval } from '../core/approvals.ts';
import { InvalidValueError } from '../core/errors.ts';
import type { Locks } from '../core/lock.ts';
import type { OrchestratorRepositoryPort } from '../core/repositories.ts';
import type { OrchestratorRun } from '../core/run.ts';
import type { NodeStates } from './nodes.ts';
import type { RunMoves } from './runMoves.ts';
import type { RunActions, RunPullRequestsPort } from './runs.ts';
import type { RunStates } from './runStates.ts';
import type { StartGate } from './starting.ts';

export interface DecisionParts {
  readonly runs: OrchestratorRepositoryPort;
  readonly turns: Locks;
  readonly starts: StartGate;
  readonly nodes: Pick<NodeStates, 'requireAvailable'>;
  readonly pullRequests: Pick<RunPullRequestsPort, 'facts'>;
  readonly moves: RunMoves;
  readonly states: RunStates;
}

export class RunDecisions implements Pick<RunActions, 'approve' | 'cancel'> {
  readonly #parts: DecisionParts;

  constructor(parts: DecisionParts) {
    this.#parts = parts;
  }

  approve(runId: string, sessionId: string): Promise<OrchestratorRun> {
    const { runs, starts, pullRequests, nodes, moves } = this.#parts;
    return this.#inTurn(runId, () =>
      starts.starting(async () => {
        const run = runs.getRun(runId);
        if ((await pullRequests.facts(run, null)) !== null) {
          throw new InvalidValueError('This run is approved with Approve & merge');
        }
        requireOpenApproval(run, runs.stepSessions(runId), sessionId);
        await nodes.requireAvailable(run.node_id);
        const moved = await moves.moveOn(run, { approved: true });
        requireMoved(moved);
        return moved;
      }),
    );
  }

  cancel(runId: string): Promise<OrchestratorRun> {
    return this.#inTurn(runId, () => {
      const run = this.#parts.runs.getRun(runId);
      if (run.state === 'cancelled') return run;
      if (run.state === 'completed') throw new InvalidValueError('The run is completed, so it cannot be cancelled');
      return this.#parts.states.change(run, { state: 'cancelled', step_id: null, failure: run.failure });
    });
  }

  async #inTurn<T>(runId: string, decide: () => T | Promise<T>): Promise<T> {
    const { runs, turns } = this.#parts;
    return turns.hold(runs.getRun(runId).node_id, decide);
  }
}
