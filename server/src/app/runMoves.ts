import { StoppingError } from '../core/errors.ts';
import type { Executors } from '../core/executor.ts';
import type { Log } from '../core/log.ts';
import { change } from '../core/model.ts';
import { type Move, nextMove, type SettledMove } from '../core/nextMove.ts';
import type { OrchestratorRepositoryPort, SnapshotRepositoryPort } from '../core/repositories.ts';
import { OrchestratorRun } from '../core/run.ts';
import type { Session } from '../core/session.ts';
import type { RunLaunches } from './runLaunches.ts';
import type { MoveFactsReader } from './runMoveFacts.ts';
import { readProfile } from './runProfiles.ts';
import type { RunReturns } from './runReturns.ts';
import type { RunPullRequestsPort } from './runs.ts';
import type { RunStates } from './runStates.ts';
import type { SignInQuestions } from './sessions.ts';

export interface MoveParts {
  readonly runs: OrchestratorRepositoryPort;
  readonly snapshots: SnapshotRepositoryPort;
  readonly executors: Executors;
  readonly pullRequests: Pick<RunPullRequestsPort, 'facts' | 'add'>;
  readonly signIns: Pick<SignInQuestions, 'mayStart'>;
  readonly facts: MoveFactsReader;
  readonly returns: RunReturns;
  readonly launches: RunLaunches;
  readonly states: RunStates;
  readonly log: Log;
}

type StartingMove = Exclude<Move, SettledMove>;
const isStarting = (move: Move): move is StartingMove =>
  move.kind === 'start_work' || move.kind === 'continue_work' || move.kind === 'start_new_agent';

export class RunMoves {
  readonly #parts: MoveParts;

  constructor(parts: MoveParts) {
    this.#parts = parts;
  }

  async moveAll(nodeId: string): Promise<void> {
    const { runs, log } = this.#parts;
    const working = runs.listRunningRuns().filter(({ node_id }) => node_id === nodeId);
    for (const run of [...working, ...(await this.#waitingForGitHub(nodeId))]) {
      try {
        await this.moveOn(run);
      } catch (error) {
        if (error instanceof StoppingError) throw error;
        log.error(`Workflow run ${run.id} could not move on`, error);
      }
    }
  }

  async moveOn(found: OrchestratorRun, { approved = false } = {}): Promise<OrchestratorRun> {
    const { runs, facts, executors } = this.#parts;
    const last = runs.stepSessions(found.id).at(-1);
    const step_id = last?.orchestrator?.step_id ?? found.current_step_id;
    const run = change(OrchestratorRun, found, { current_step_id: step_id });
    const known = await facts.read(run, last, approved);
    const move = nextMove(known);
    if (!isStarting(move)) return this.#carryOut(run, known.step_id, move);
    if (!(await executors.of(run.node_id).node.isAvailable())) return run;
    return this.#start(run, move);
  }

  async #waitingForGitHub(nodeId: string): Promise<OrchestratorRun[]> {
    const { runs, pullRequests } = this.#parts;
    const found: OrchestratorRun[] = [];
    for (const run of runs.listWaitingRuns().filter(({ node_id }) => node_id === nodeId)) {
      if ((await pullRequests.facts(run, null)) !== null) found.push(run);
    }
    return found;
  }

  #start(run: OrchestratorRun, move: StartingMove): Promise<OrchestratorRun> {
    const last = this.#parts.runs.stepSessions(run.id).at(-1);
    if (move.kind === 'start_work' || last === undefined) return this.#startLostWork(run);
    return move.kind === 'continue_work' ? this.#continue(run, move, last) : this.#parts.returns.startNewAgent(run, move, last);
  }

  #continue(run: OrchestratorRun, { reason }: Extract<Move, { kind: 'continue_work' }>, last: Session): Promise<OrchestratorRun> {
    return this.#parts.returns.continueWork(run, reason, last);
  }

  #carryOut(run: OrchestratorRun, step_id: string, move: SettledMove): OrchestratorRun {
    const { states, pullRequests } = this.#parts;
    switch (move.kind) {
      case 'wait':
        return run;
      case 'follow':
        return states.change(run, { state: move.state, step_id });
      case 'publish':
        pullRequests.add(run.id, move.commit);
        return run;
      case 'ask_for_approval':
        return run.state === 'waiting_input' ? run : states.change(run, { state: 'waiting_input', step_id });
      case 'complete':
        return states.change(run, { state: 'completed', step_id: null });
      case 'cancel':
        return states.change(run, { state: 'cancelled', step_id: null });
      case 'fail': {
        const shown = move.reason.kind === 'step_failed' ? null : step_id;
        return states.change(run, { state: 'failed', step_id: shown, failure: move.reason });
      }
    }
  }

  async #startLostWork(run: OrchestratorRun): Promise<OrchestratorRun> {
    const { runs, snapshots, signIns, launches, states } = this.#parts;
    const queueAgain = () => states.change(run, { state: 'queued', step_id: run.current_step_id });
    try {
      const profile = readProfile(snapshots, run);
      if (!signIns.mayStart(profile.provider, null)) return queueAgain();
      const start = await launches.firstStart(run, profile);
      if (start.kind !== 'start') return queueAgain();
      const mayStart = () => runs.stepSessions(run.id).length === 0;
      return (await launches.launch({ run, profile, start, mayStart })) ?? run;
    } catch (error) {
      launches.failUnstarted(run, error);
      return runs.getRun(run.id);
    }
  }
}
