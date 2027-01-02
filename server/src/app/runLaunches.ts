import { ExpectedError } from '../core/errors.ts';
import { newId } from '../core/ids.ts';
import { create } from '../core/model.ts';
import type { ClockPort } from '../core/providers.ts';
import type { OrchestratorRepositoryPort, ProjectRepositoryPort } from '../core/repositories.ts';
import type { OrchestratorRun } from '../core/run.ts';
import { type RunProfile, WORK_STEP } from '../core/runProfile.ts';
import { Session } from '../core/session.ts';
import type { QueueHold } from '../core/starts.ts';
import type { RunSources } from './runs.ts';
import type { RunStates } from './runStates.ts';
import type { SessionsForRuns, StartOptions } from './sessions.ts';

export interface WorkStart {
  readonly kind: 'start';
  readonly session_id: string;
  readonly prompt: string;
  readonly source_ref: string;
  readonly needs_graphics: boolean;
  readonly options: StartOptions;
}

export interface Launch {
  readonly run: OrchestratorRun;
  readonly profile: RunProfile;
  readonly start: WorkStart;
  readonly mayStart?: () => boolean;
}

interface LaunchParts {
  readonly runs: OrchestratorRepositoryPort;
  readonly projects: ProjectRepositoryPort;
  readonly sessions: Pick<SessionsForRuns, 'starts' | 'start'>;
  readonly sources: RunSources;
  readonly states: RunStates;
  readonly clock: ClockPort;
}

const branchOf = (run: OrchestratorRun): string => `nightdokk/${run.id}`;

export class RunLaunches {
  readonly #parts: LaunchParts;

  constructor(parts: LaunchParts) {
    this.#parts = parts;
  }

  async firstStart(run: OrchestratorRun, { prompt }: RunProfile): Promise<WorkStart | QueueHold> {
    const work = { kind: 'start', session_id: newId(), prompt, needs_graphics: false } as const;
    if (run.source_ref !== null) return { ...work, source_ref: run.source_ref, options: { source: { kind: 'source_ref' } } };
    const folder = await this.#parts.sources.folderOf(run);
    if (typeof folder !== 'string') return folder;
    const source_ref = folder === 'owner' ? this.#parts.projects.getProject(run.project_id).repo_path : branchOf(run);
    return { ...work, source_ref, options: { source: { kind: 'project', folder } } };
  }

  async launch({ run, profile, start, mayStart = () => true }: Launch): Promise<OrchestratorRun | null> {
    const { sessions, states } = this.#parts;
    const step_id = run.current_step_id || WORK_STEP;
    const session = this.#newSession({ run, profile, start }, step_id);
    return sessions.starts.starting(async () => {
      if (!mayStart()) return null;
      const started = states.change(run, { state: 'running', step_id });
      try {
        await sessions.start(session, start.prompt, start.options);
      } catch (error) {
        if (error instanceof ExpectedError) this.#fail(started, step_id, error);
        throw error;
      }
      return started;
    });
  }

  failUnstarted(run: OrchestratorRun, error: unknown): void {
    if (!(error instanceof ExpectedError)) throw error;
    if (this.#parts.runs.getRun(run.id).state !== run.state) return;
    this.#fail(run, run.current_step_id || 'unknown', error);
  }

  #fail(run: OrchestratorRun, step_id: string, { message }: ExpectedError): void {
    this.#parts.states.change(run, { state: 'failed', step_id, failure: { kind: 'launch_failed', step_id, error: message } });
  }

  #newSession({ run, profile, start }: Launch, step_id: string): Session {
    const now = this.#parts.clock.now();
    return create(Session, {
      id: start.session_id,
      node_id: run.node_id,
      project_id: run.project_id,
      snapshot_id: run.snapshot_id,
      orchestrator: { run_id: run.id, step_id },
      title: run.name,
      provider: profile.provider,
      agent: profile.agent,
      mode: profile.mode,
      source_ref: start.source_ref,
      branch_name: branchOf(run),
      needs_graphics: start.needs_graphics,
      state: 'queued',
      created_at: now,
      updated_at: now,
    });
  }
}
