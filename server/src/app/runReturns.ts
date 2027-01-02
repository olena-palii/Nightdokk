import { ExpectedError, NodeUnavailableError } from '../core/errors.ts';
import type { StartNewAgent } from '../core/nextMove.ts';
import type { ClockPort } from '../core/providers.ts';
import type { OrchestratorRepositoryPort, SnapshotRepositoryPort } from '../core/repositories.ts';
import type { OrchestratorRun } from '../core/run.ts';
import { WORK_STEP } from '../core/runProfile.ts';
import { inOneLine, type ReturnReason, runReturn, type TakenOver } from '../core/runReturns.ts';
import { MENTION_IS_GONE, newAgentPrompt } from '../core/runStages.ts';
import { newId } from '../core/ids.ts';
import type { Session } from '../core/session.ts';
import type { RunLaunches } from './runLaunches.ts';
import { readProfile } from './runProfiles.ts';
import type { RunRemarks } from './runRemarks.ts';
import type { RunPullRequestsPort } from './runs.ts';
import type { RunStates } from './runStates.ts';
import type { SessionsForRuns } from './sessions.ts';

export interface ReturnParts {
  readonly runs: OrchestratorRepositoryPort;
  readonly snapshots: SnapshotRepositoryPort;
  readonly sessions: Pick<SessionsForRuns, 'starts' | 'continueWork' | 'mayStillRun'>;
  readonly pullRequests: Pick<RunPullRequestsPort, 'sentBack'>;
  readonly remarks: RunRemarks;
  readonly launches: RunLaunches;
  readonly states: RunStates;
  readonly clock: ClockPort;
}

export class RunReturns {
  readonly #parts: ReturnParts;

  constructor(parts: ReturnParts) {
    this.#parts = parts;
  }

  async continueWork(run: OrchestratorRun, reason: ReturnReason, session: Session): Promise<OrchestratorRun> {
    const { runs, sessions, remarks, states } = this.#parts;
    if (await sessions.mayStillRun(session)) return run;
    const step_id = run.current_step_id || WORK_STEP;
    return sessions.starts.starting(async () => {
      try {
        const remark = await remarks.write(run, reason, session.id);
        await sessions.continueWork(session, remark, () => {
          this.#save(run, reason, { session, new_agent: false });
          states.change(run, { state: 'running', step_id });
        });
      } catch (error) {
        if (!(error instanceof ExpectedError)) throw error;
        if (error instanceof NodeUnavailableError || (await sessions.mayStillRun(session))) return run;
        return states.change(run, { state: 'failed', step_id, failure: { kind: 'launch_failed', step_id, error: error.message } });
      }
      return runs.getRun(run.id);
    });
  }

  async startNewAgent(run: OrchestratorRun, move: StartNewAgent, previous: Session): Promise<OrchestratorRun> {
    const { snapshots, launches } = this.#parts;
    const profile = readProfile(snapshots, run);
    const start = {
      kind: 'start',
      session_id: newId(),
      prompt: await this.#promptOf(run, move, { task: profile.prompt, previous }),
      source_ref: previous.branch_name,
      needs_graphics: previous.needs_graphics,
      options: {
        source: { kind: 'workspace_of', previous: previous.id },
        saveWith: (session: Session) => this.#saveWith(run, move, session),
      },
    } as const;
    return (await launches.launch({ run, profile, start })) ?? run;
  }

  async #promptOf(run: OrchestratorRun, move: StartNewAgent, from: { task: string; previous: Session }): Promise<string> {
    const { runs, remarks } = this.#parts;
    const returns = runs.listReturns(run.id);
    const past = move.is_return || move.is_settled ? returns : returns.slice(0, -1);
    const written: string[] = move.is_settled ? [MENTION_IS_GONE] : [];
    for (const reason of move.is_settled ? [] : [move.reason, move.refused_since]) {
      if (reason !== null) written.push(await remarks.write(run, reason, from.previous.id));
    }
    const { head } = runs.runFacts(run.id);
    return newAgentPrompt({ task: from.task, known: head, earlier: past.map(inOneLine), remarks: written });
  }

  #saveWith(run: OrchestratorRun, move: StartNewAgent, session: Session): undefined {
    if (move.is_return) this.#save(run, move.reason, { session, new_agent: true });
    else if (!move.is_settled) this.#parts.pullRequests.sentBack(run.id);
  }

  #save(run: OrchestratorRun, reason: ReturnReason, taken: TakenOver): void {
    const { runs, pullRequests, clock } = this.#parts;
    runs.addReturn(runReturn(reason, runs.listReturns(run.id).length + 1, taken, clock.now()));
    pullRequests.sentBack(run.id);
  }
}
