import path from 'node:path';
import { vi } from 'vitest';
import { LimitScheduler } from '../app/limitScheduler.ts';
import { ServerStartGate } from '../app/startGate.ts';
import { inNewContext } from '../core/lock.ts';
import type { RunPullRequestsPort } from '../app/runs.ts';
import type { OrchestratorRun } from '../core/run.ts';
import type { RunProfile } from '../core/runProfile.ts';
import type { Run } from '../core/runs.ts';
import { changeSession, type Session } from '../core/session.ts';
import { noPullRequests } from '../features/pull-requests/pullRequests.ts';
import { noCopies } from '../features/run-copies/runCopies.ts';
import { type Records, recordsOf } from '../start/records.ts';
import { type JoinedRuns, joinRuns } from '../start/runs.ts';
import { type JoinedSessions, joinSessions, type SessionNeeds } from '../start/sessions.ts';
import { pretendProvider } from './pretendProvider.ts';
import { pretendWaiting } from './pretendWaiting.ts';
import { WORK } from './runWorld.ts';
import { ID } from './samples.ts';
import { storedSession, temporaryFolder } from './storedSession.ts';
import { PretendExecutor } from './stories/pretendExecutor.ts';
import { PretendClock } from './stories/pretendParts.ts';

const HOME = '/projects/demo';

interface Given {
  readonly profile?: RunProfile;
  readonly isChecked?: boolean;
  readonly pullRequests?: RunPullRequestsPort;
}

export class JoinedWorld {
  readonly database = storedSession().database;
  readonly folder = temporaryFolder();
  readonly clock = new PretendClock();
  readonly executor = new PretendExecutor(HOME, this.clock);
  readonly log = { info: vi.fn(), warning: vi.fn(), error: vi.fn() };
  readonly connection = { isDown: false };
  readonly #home: string;
  readonly #pullRequests: RunPullRequestsPort;
  #actions: (() => Promise<void>)[] = [];
  records!: Records;
  sessions!: JoinedSessions;
  runs!: JoinedRuns;
  scheduler!: LimitScheduler;

  private constructor({ isChecked = false, pullRequests = noPullRequests }: Given) {
    this.#home = isChecked ? HOME : '/projects/nightdokk';
    this.#pullRequests = pullRequests;
    this.database.runScript('PRAGMA synchronous = OFF');
  }

  static async open(given: Given = {}): Promise<JoinedWorld> {
    const world = new JoinedWorld(given);
    await world.restart();
    return world;
  }

  static async withRun({ profile = WORK, ...given }: Given = {}): Promise<{ world: JoinedWorld; id: string }> {
    const world = await JoinedWorld.open(given);
    return { world, id: await world.start(profile) };
  }

  async restart(): Promise<void> {
    const { database, executor, clock, log, folder } = this;
    this.#actions = [];
    this.records = recordsOf(database);
    const needs: SessionNeeds = {
      records: this.records,
      executors: executor,
      nodeId: ID,
      clock,
      connection: { reaches: () => Promise.resolve(!this.connection.isDown) },
      providers: new Map([['codex', pretendProvider]]),
      image: 'agent',
      data: folder,
      environment: { NIGHTDOKK_FORBIDDEN_PHRASES: path.join(folder, 'phrases.txt') },
      projectPlaceOf: ({ project_id }) => ({ id: project_id, folder: 'owner' }),
      starts: new ServerStartGate(),
      spawn: (work, failure) => {
        if (failure.startsWith('The action of session')) this.#actions.push(work);
      },
      log,
      agentPauses: pretendWaiting(),
    };
    this.sessions = joinSessions(needs);
    const ofRuns = { database, home: this.#home, joined: this.sessions, pullRequests: this.#pullRequests, sources: noCopies };
    this.runs = joinRuns({ ...needs, ...ofRuns });
    this.scheduler = this.#scheduler(needs);
    await this.look();
  }

  look(): Promise<void> {
    return this.sessions.nodes.look(ID);
  }

  async start(profile = WORK): Promise<string> {
    return (await this.runs.queue.start(profile, { node_id: ID, project_id: ID, key: null, tags: [] })).id;
  }

  tick(): Promise<void> {
    return this.runs.queue.tick(ID, () => this.runs.moves.moveAll(ID));
  }

  async carryOutActions(): Promise<void> {
    for (const action of this.#actions.splice(0)) await inNewContext(action);
  }

  cancel(runId: string): Promise<OrchestratorRun> {
    return this.runs.actions.cancel(runId);
  }

  async cancelStep(runId: string): Promise<void> {
    this.sessions.service.cancel(this.step(runId).id);
    await this.carryOutActions();
  }

  run(runId: string): OrchestratorRun {
    return this.records.runs.getRun(runId);
  }

  shown(runId: string): Run {
    return this.runs.service.getRun(runId);
  }

  steps(runId: string): Session[] {
    return this.records.runs.stepSessions(runId);
  }

  step(runId: string): Session {
    const last = this.steps(runId).at(-1);
    if (last === undefined) throw new Error(`Run ${runId} has no session`);
    return last;
  }

  containerOf(runId: string): string {
    const { container_id } = this.step(runId);
    if (container_id === null) throw new Error(`Run ${runId} has no container`);
    return container_id;
  }

  changeStep(runId: string, changes: Partial<Session>): void {
    this.records.sessions.updateSession(changeSession(this.step(runId), changes));
  }

  async says(runId: string, ...lines: readonly string[]): Promise<void> {
    const container = this.containerOf(runId);
    this.executor.containers.says(container, lines);
    this.executor.containers.exits(container, 0);
    await this.sessions.output.read(this.step(runId).id, container);
  }

  async loseTheContainer(runId: string): Promise<void> {
    await this.executor.of().containers.discard(this.containerOf(runId));
    await this.restart();
  }

  #scheduler(needs: SessionNeeds): LimitScheduler {
    const { sessions: joined, records } = this;
    return new LimitScheduler({
      ...needs,
      ...joined,
      sessions: records.sessions,
      limits: records.limits,
      failedStarts: joined.launches.failedStarts,
    });
  }
}
