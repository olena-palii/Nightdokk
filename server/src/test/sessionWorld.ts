import { vi } from 'vitest';
import { pretendWaiting } from './pretendWaiting.ts';
import { SessionContainers } from '../app/containers.ts';
import { type Launch, SessionLaunches } from '../app/sessionLaunches.ts';
import { ContainerCleanup } from '../app/containerCleanup.ts';
import { OwnersInUse } from '../app/ownersInUse.ts';
import { ServerStartGate } from '../app/startGate.ts';
import { AgentStarts } from '../app/agentStarts.ts';
import { SessionStates } from '../app/sessionStates.ts';
import { SessionStops } from '../app/sessionStops.ts';
import { Locks } from '../core/lock.ts';
import { SessionTurns } from '../app/sessionTurns.ts';
import { create } from '../core/model.ts';
import { Ending } from '../core/endings.ts';
import type { Session } from '../core/session.ts';
import { later, type Time } from '../core/time.ts';
import { SqliteActionRepository } from '../database/actions.ts';
import type { Database } from '../database/database.ts';
import { SqliteEventRepository } from '../database/events.ts';
import { SqliteOrchestratorRepository } from '../database/orchestrators.ts';
import { SqliteSessionRepository } from '../database/sessions.ts';
import { sql } from '../database/sql.ts';
import { PretendContainers } from './pretendContainers.ts';
import { idOf, NOW } from './samples.ts';
import { aRun } from './storedRuns.ts';
import { anotherSession, storedSession } from './storedSession.ts';

export class SessionWorld {
  readonly database: Database;
  readonly records;
  readonly podman = new PretendContainers();
  readonly log = { info: vi.fn(), warning: vi.fn(), error: vi.fn() };
  readonly compressed: string[] = [];
  readonly session: Session;
  readonly clock = { now: (): Time => this.now };
  now: Time = later(NOW, 60_000);
  turns!: SessionTurns;
  logTurns!: Locks;
  states!: SessionStates;
  containers!: SessionContainers;
  stops!: SessionStops;
  launches!: SessionLaunches;
  cleanup!: ContainerCleanup;
  starts!: ServerStartGate;
  readonly inUse = new OwnersInUse();
  readonly connections = { noteStart: vi.fn() };

  constructor(database: Database, session: Session) {
    this.database = database;
    this.session = session;
    this.records = {
      sessions: new SqliteSessionRepository(database),
      events: new SqliteEventRepository(database),
      actions: new SqliteActionRepository(database),
    };
    this.restart();
  }

  restart(): void {
    const { records, clock, log, connections } = this;
    const executors = this.podman.executors();
    this.turns = new SessionTurns();
    this.logTurns = new Locks('log');
    this.states = new SessionStates(records, clock);
    this.containers = new SessionContainers({ ...records, clock, log, executors });
    const logs = {
      compress: (id: string): Promise<void> => {
        this.compressed.push(id);
        return Promise.resolve();
      },
    };
    this.stops = new SessionStops({
      records,
      clock,
      log,
      logs,
      turns: this.turns,
      logTurns: this.logTurns,
      states: this.states,
      containers: this.containers,
    });
    this.starts = new ServerStartGate();
    const { turns, states, containers, stops, inUse } = this;
    this.cleanup = new ContainerCleanup({
      ...records,
      clock,
      log,
      stops,
      inUse,
      starts: this.starts,
      executors: { beforeRecovery: (nodeId) => executors.of(nodeId) },
    });
    const starts = new AgentStarts(log, pretendWaiting());
    this.launches = new SessionLaunches({ records, executors, connections, turns, states, containers, stops, starts, log });
  }

  stored(): Session {
    return this.records.sessions.getSession(this.session.id);
  }

  actions(): string[] {
    return this.database
      .all(sql`SELECT kind, state, container_id FROM session_actions WHERE session_id = ${this.session.id} ORDER BY id`)
      .map((action) => [action['kind'], action['state'], action['container_id']].filter((part) => part !== null).join(' '));
  }

  eventKinds(): string[] {
    return this.records.events.listEvents(this.session.id).map(({ kind }) => kind);
  }

  launch(launch: Partial<Launch> = {}, session = this.session): Promise<Session> {
    const place = { kind: 'session', id: session.id } as const;
    const order = {
      owner: place,
      workspace: place,
      image: 'agent',
      command: ['work'],
      provider: 'codex',
      hosts: [],
      needs_graphics: false,
    };
    return this.launches.launch(session, { order, ...launch });
  }

  async cancel(): Promise<Session> {
    this.stops.acceptCancel(this.session.id);
    return this.stops.carryOut(this.session.id);
  }

  async archive(): Promise<Session> {
    this.stops.acceptArchive(this.session.id);
    return this.stops.carryOut(this.session.id);
  }

  report(state: Ending['state'], read = this.stored()): Promise<Session> {
    const still = (session: Session): boolean => session.state === 'running' && session.container_id === read.container_id;
    return this.stops.report(read.id, still, (session) => {
      const asked = state === 'waiting_input' && this.states.event(session, { kind: 'input_requested', payload: { prompt: 'Which?' } });
      const paused = state === 'paused_limit' ? { resume_at: this.now } : null;
      return this.states.saveEnding(session, create(Ending, { state, paused, question_id: asked === false ? null : asked.id }));
    });
  }
}

const AGENT = { running: true, started: true };
const ENDED = { started: true, network_open: false, exit_code: 0 };

const SITUATIONS = {
  provisioning: { fields: { state: 'provisioning' }, container: null },
  running: { fields: { state: 'running', container_id: 'c1' }, container: AGENT },
  waiting_input: { fields: { state: 'waiting_input', container_id: 'c1', question_id: 1 }, container: ENDED },
  completed: { fields: { state: 'completed', container_id: 'c1' }, container: ENDED },
  fetched_step: {
    fields: {
      state: 'completed',
      container_id: 'c1',
      orchestrator: { run_id: idOf(40), step_id: 'implement' },
      branch_fetch: { kind: 'fetched', at: NOW, head: 'a'.repeat(40) },
    },
    container: ENDED,
  },
  paused_limit: { fields: { state: 'paused_limit', container_id: 'c1', paused_limit: { resume_at: NOW } }, container: ENDED },
} as const satisfies Record<string, { fields: Partial<Session>; container: object | null }>;

export type Situation = keyof typeof SITUATIONS;

export function worldsOf(): (situation: Situation) => SessionWorld {
  const { database } = storedSession();
  database.runScript('PRAGMA synchronous = OFF');
  new SqliteOrchestratorRepository(database).createRun(aRun(40));
  let number = 1;
  return (situation) => {
    number += 1;
    const { fields, container } = SITUATIONS[situation];
    const session = anotherSession(number, fields);
    const world = new SessionWorld(database, session);
    world.records.sessions.createSession(session);
    if (container !== null) world.podman.add(session.id, container);
    return world;
  };
}

export const aWorld = (situation: Situation): SessionWorld => worldsOf()(situation);
