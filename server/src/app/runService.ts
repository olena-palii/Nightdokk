import { NotFoundError } from '../core/errors.ts';
import type { RunRecords, RunRepositoryPort, SessionRepositoryPort, TokenUsageRepositoryPort } from '../core/repositories.ts';
import type { RunQuery } from '../core/run.ts';
import { addCounts, buildRuns, type Run, withHold, withoutNode } from '../core/runs.ts';
import type { TokenCounts } from '../core/usage.ts';
import type { NodeStates } from './nodes.ts';
import type { RunActions } from './runs.ts';

export interface ModelUsage extends TokenCounts {
  readonly model: string | null;
}

export interface SessionUsage {
  readonly by_model: readonly ModelUsage[];
  readonly totals: TokenCounts;
}

interface ServiceParts {
  readonly runs: RunRepositoryPort;
  readonly sessions: Pick<SessionRepositoryPort, 'getSession'>;
  readonly usage: Pick<TokenUsageRepositoryPort, 'usageByModel'>;
  readonly nodes: Pick<NodeStates, 'isDown'>;
  readonly queue: Pick<RunActions, 'heldRuns'>;
}

export class RunService {
  readonly #parts: ServiceParts;

  constructor(parts: ServiceParts) {
    this.#parts = parts;
  }

  listRuns(query: RunQuery): Run[] {
    return this.#build(this.#parts.runs.listRunRecords(query));
  }

  getRun(runId: string): Run {
    const [run] = this.#build(this.#parts.runs.getRunRecords(runId));
    if (run === undefined) throw new NotFoundError(`Run not found: ${runId}`);
    return run;
  }

  sessionUsage(sessionId: string): SessionUsage {
    this.#parts.sessions.getSession(sessionId);
    const by_model = [...this.#parts.usage.usageByModel(sessionId)].map(([model, counts]) => ({ ...counts, model }));
    return { by_model, totals: addCounts(by_model) };
  }

  #build(records: RunRecords): Run[] {
    const { nodes, queue } = this.#parts;
    return buildRuns(records).map((run) => {
      const shown = withHold(run, queue.heldRuns(run.node_id));
      return nodes.isDown(run.node_id) ? withoutNode(shown) : shown;
    });
  }
}
