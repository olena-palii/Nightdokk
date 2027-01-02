import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { BranchFetches } from '../app/branchFetches.ts';
import { LogArchive } from '../app/logArchive.ts';
import { NodeWatch } from '../app/nodeWatch.ts';
import { SessionRecovery } from '../app/sessionRecovery.ts';
import { type Session, workspaceId } from '../core/session.ts';
import { SqliteNodeRepository } from '../database/catalog.ts';
import { idOf } from './samples.ts';
import { aNewSession, aResumable, type ServiceWorld } from './serviceWorld.ts';
import type { Situation } from './sessionWorld.ts';

export interface LeftLog {
  text(): string | null;
  archived(): string;
}

type LeftOverLogs = Pick<LogArchive, 'foldersWithLog' | 'compressLeftOver'>;

export class RecoveryWorld {
  readonly service: ServiceWorld;
  readonly compressions: (() => Promise<void>)[] = [];
  logs!: LeftOverLogs;
  readonly #ownLogs: LeftOverLogs | null;
  recovery!: SessionRecovery;
  watch!: NodeWatch;
  fetches!: BranchFetches;

  constructor(service: ServiceWorld, logs: LeftOverLogs | null = null) {
    this.service = service;
    this.#ownLogs = logs;
    service.computer.workspaces.set(workspaceId(service.world.session), '/workspace');
    this.#build();
  }

  restart(): void {
    this.service.restart();
    this.compressions.length = 0;
    this.#build();
  }

  #build(): void {
    const { service, world, records } = this;
    const { clock, log, states, stops, cleanup, logTurns } = world;
    const executors = { beforeRecovery: (nodeId: string) => service.executors.of(nodeId) };
    const spawn = (work: () => Promise<void>): void => void this.compressions.push(work);
    this.logs = this.#ownLogs ?? new LogArchive({ logTurns, spawn }, { folder: this.#logFolder, maxStreamBytes: 1000 }, log);
    const { output } = service.reading;
    this.recovery = new SessionRecovery({ sessions: records.sessions, executors, states, stops, output, cleanup, logs: this.logs });
    const nodes = new SqliteNodeRepository(world.database);
    this.watch = new NodeWatch({ nodes, executors, recovery: this.recovery, clock, log });
    this.fetches = new BranchFetches({
      sessions: records.sessions,
      executors: service.executors,
      stops,
      nodes: this.watch,
      projectPlaceOf: ({ project_id }) => ({ id: project_id, folder: 'owner' }),
      environment: {
        NIGHTDOKK_FORBIDDEN_PHRASES: path.join(this.#logFolder, 'phrases.txt'),
        NIGHTDOKK_FORBIDDEN_MESSAGE: path.join(this.#logFolder, 'message.txt'),
      },
      clock,
      log,
    });
  }

  get #logFolder(): string {
    return path.join(this.service.reading.folder, 'logs');
  }

  get world() {
    return this.service.world;
  }

  get podman() {
    return this.world.podman;
  }

  get records() {
    return this.world.records;
  }

  get session(): Session {
    return this.world.stored();
  }

  get running(): string[] {
    return this.podman.running(this.session.id);
  }

  get node(): string {
    return this.session.node_id;
  }

  recover(): Promise<void> {
    return this.recovery.recover(this.node);
  }

  async recoverAfterARestart(): Promise<void> {
    this.restart();
    await this.recover();
  }

  async carryOutWaiting(): Promise<Session> {
    this.service.waitingActions.carryOutWaiting();
    return this.service.runJobs();
  }

  writeLog(name: string, text: string): LeftLog {
    const folder = path.join(this.#logFolder, name);
    mkdirSync(folder, { recursive: true });
    writeFileSync(path.join(folder, 'stream.jsonl'), text);
    return this.logOf(name);
  }

  logOf(name: string): LeftLog {
    const stream = path.join(this.#logFolder, name, 'stream.jsonl');
    return {
      text: () => (existsSync(stream) ? readFileSync(stream, 'utf-8') : null),
      archived: () => gunzipSync(readFileSync(`${stream}.gz`)).toString(),
    };
  }

  refuse(call: string): void {
    this.podman.pause = (label) => Promise.resolve(label.startsWith(call) ? 'refused' : 'works');
  }

  answer(): void {
    this.podman.pause = () => Promise.resolve('works');
  }
}

export async function anEndedStep(): Promise<RecoveryWorld> {
  const own = new RecoveryWorld(aNewSession({}, { orchestrator: { run_id: idOf(40), step_id: 'implement' } }));
  await own.service.startAndRead('done');
  return own;
}

export const aRecovery = (situation: Situation): RecoveryWorld => new RecoveryWorld(aResumable(situation));
