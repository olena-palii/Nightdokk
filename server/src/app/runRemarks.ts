import type { OrchestratorRepositoryPort } from '../core/repositories.ts';
import type { OrchestratorRun } from '../core/run.ts';
import type { ReturnReason } from '../core/runReturns.ts';
import { checksRemark, mentionRemark } from '../core/runStages.ts';
import type { CheckLogs, RunPullRequestsPort } from './runs.ts';

export interface RemarkParts {
  readonly runs: Pick<OrchestratorRepositoryPort, 'runFacts'>;
  readonly checkLogs: Pick<CheckLogs, 'read'>;
  readonly pullRequests: Pick<RunPullRequestsPort, 'remarks'>;
}

export class RunRemarks {
  readonly #parts: RemarkParts;

  constructor(parts: RemarkParts) {
    this.#parts = parts;
  }

  async write(run: OrchestratorRun, reason: ReturnReason, sessionId: string): Promise<string> {
    if (reason.kind === 'mention_refused') return mentionRemark(reason.report);
    const { runs, checkLogs, pullRequests } = this.#parts;
    const { commit } = reason;
    const { checks_passed } = runs.runFacts(run.id);
    const parts = await pullRequests.remarks(run, sessionId);
    const hasFailed = commit !== null && checks_passed.get(commit) === false;
    if (reason.kind !== 'checks_failed' && !hasFailed) return parts.join('\n\n');
    const log = commit === null ? null : await checkLogs.read(run.id, commit);
    return [checksRemark(commit, log), ...parts].join('\n\n');
  }
}
