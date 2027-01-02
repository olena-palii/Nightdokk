import { performance } from 'node:perf_hooks';
import { createApi } from '../api/app.ts';
import { listen } from '../api/listen.ts';
import { type BackgroundJob, endsWithin, guarded, type Spawn, spawnWith } from '../app/background.ts';
import { HomeProject } from '../app/homeProject.ts';
import { ProjectService } from '../app/projectService.ts';
import type { FeatureFlags } from '../core/flags.ts';
import { DailyBackups } from '../database/backups.ts';
import { registerLocalNode } from '../database/catalog.ts';
import { pageVersionReader } from '../database/updateState.ts';
import type { CodeRepository } from '../core/updates.ts';
import type { OpenDatabase } from '../database/openDatabase.ts';
import { SqliteRetentionRepository } from '../database/retention.ts';
import type { ConsoleLog } from './consoleLog.ts';
import { endInOrder } from './endInOrder.ts';
import { joinGitHub } from './github.ts';
import { joinJobs } from './jobs.ts';
import { joinUpdates } from './updates.ts';
import { recordsOf } from './records.ts';
import { RequestsUnderWay } from './requestsUnderWay.ts';
import { routesOf } from './routes.ts';
import { joinRuns } from './runs.ts';
import { joinSessions, type SessionNeeds } from './sessions.ts';
import type { StopRequest } from './stopRequest.ts';

const FIRST_LOOK_MS = 10_000;

type GivenToSessions = 'clock' | 'connection' | 'providers' | 'image' | 'data' | 'environment' | 'starts' | 'agentPauses' | 'readerPause';

export interface KeptExecutor {
  readonly executors: SessionNeeds['executors'];
  readonly keep: (stopped: AbortSignal) => Promise<void>;
  readonly codeIn: (folder: string) => CodeRepository;
  readonly ready: Promise<unknown>;
}

export interface ServerParts extends Pick<SessionNeeds, GivenToSessions> {
  readonly open: OpenDatabase;
  readonly backups: string;
  readonly home: string;
  readonly code: string;
  readonly commit: string | null;
  readonly flags: FeatureFlags;
  readonly startId: string;
  readonly spawn?: Spawn;
  readonly logsRequests: boolean;
  readonly holdAwake: (isAwake: boolean) => void;
  readonly log: Pick<ConsoleLog, 'info' | 'warning' | 'error' | 'beQuiet'>;
  readonly keepExecutor: (isRecovered: (nodeId: string) => boolean, nodeId: string) => KeptExecutor;
}

export function joinServer(parts: ServerParts & { readonly stopping: AbortSignal }) {
  const { open, clock, home, log } = parts;
  const { database } = open;
  const nodeId = registerLocalNode(database, clock.now());
  const records = recordsOf(database);
  const { executors, codeIn, keep, ready } = parts.keepExecutor((node) => sessions.nodes.isRecovered(node), nodeId);
  const github = joinGitHub();
  const needs: SessionNeeds = {
    ...parts,
    records,
    executors,
    nodeId,
    projectPlaceOf: github.projectPlaceOf,
    spawn: parts.spawn ?? spawnWith(log),
  };
  const sessions = joinSessions(needs);
  const runs = joinRuns({ ...needs, ...github, database, home, joined: sessions });
  const projects = new ProjectService({ projects: records.projects, executors, nodeId, clock, log });
  const repository = new SqliteRetentionRepository(database, log);
  const backups = new DailyBackups(repository, parts.backups, () => clock.now());
  const { loop, beside } = joinJobs({ ...needs, database, repository, backups, joined: sessions, runs, holdAwake: parts.holdAwake });
  const homeProject = new HomeProject({ projects, home, log });
  const pageVersion = pageVersionReader(parts.environment, { code: parts.code, project: home }, log);
  const updates = joinUpdates({ ...parts, executors, codeIn, nodeId, pageVersion });
  const api = createApi({
    startId: parts.startId,
    log,
    routes: [
      ...routesOf({ ...parts, database, records, sessions, runs, projects, backups, resourceUsage: beside.resourceUsage }),
      ...updates.routes,
    ],
  });
  return {
    routes: api,
    api: new RequestsUnderWay(api, parts.logsRequests ? log : null),
    keep,
    ready,
    loop,
    homeProject,
    beside,
    github: github.jobs,
    updates,
  };
}

export interface StartedServer {
  readonly port: number;
  end(): Promise<boolean>;
}

export async function startServer(parts: ServerParts, stop: StopRequest, address: { host: string; port: number }): Promise<StartedServer> {
  const { open, starts, log } = parts;
  const { api, keep, ready, loop, homeProject, beside, github, updates } = joinServer({ ...parts, stopping: stop.signal });
  const executorStopped = new AbortController();
  const kept = keep(executorStopped.signal);
  const executorAnswers = endsWithin(Promise.race([ready, stop.asked]), FIRST_LOOK_MS);
  const run = async (job: BackgroundJob): Promise<void> => {
    await executorAnswers;
    await guarded(log, () => job.run(stop.signal), 'A background job ended unexpectedly');
  };
  const registered = run(homeProject);
  const ended = Promise.all([registered, ...[loop, ...Object.values(beside), ...github, ...updates.jobs].map(run)]);
  const end = (endRequests: (waitMs: number) => Promise<void>): Promise<boolean> =>
    endInOrder({
      deadline: stop.deadline,
      starts,
      jobs: ended,
      log,
      endRequests,
      closeDatabase: () => {
        log.beQuiet();
        open.database.close();
      },
      endExecutor: () => {
        executorStopped.abort();
        return kept;
      },
    });
  await endsWithin(Promise.race([Promise.all([loop.firstLook, registered]), ended, stop.asked]), FIRST_LOOK_MS);
  try {
    const listening = await listen(api, address.port, address.host);
    log.info(`Nightdokk serves on http://${address.host.includes(':') ? `[${address.host}]` : address.host}:${String(listening.port)}`);
    const endRequests = async (waitMs: number): Promise<void> => {
      await listening.close(waitMs);
      await endsWithin(api.allAnswered(), stop.deadline - performance.now());
    };
    return { port: listening.port, end: () => end(endRequests) };
  } catch (error) {
    stop.askToStop();
    await end(() => Promise.resolve());
    throw error;
  }
}
