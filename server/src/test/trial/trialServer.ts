import path from 'node:path';
import process from 'node:process';
import { ServerStartGate } from '../../app/startGate.ts';
import { SystemClock } from '../../app/systemClock.ts';
import type { ContainerPort } from '../../core/executor.ts';
import { flagsFromEnv } from '../../core/flags.ts';
import { SqliteProjectRepository } from '../../database/catalog.ts';
import { openDatabase } from '../../database/openDatabase.ts';
import { keepExecutor } from '../../executor/keptExecutor.ts';
import { startExecutor } from '../../executor/startExecutor.ts';
import { ConsoleLog } from '../../start/consoleLog.ts';
import { type ServerParts, startServer } from '../../start/server.ts';
import { StopRequest } from '../../start/stopRequest.ts';
import { WatchedExecutors } from '../connections.ts';
import { EXECUTOR_PROGRAM } from '../executorProgram.ts';
import { pretendCodeIn } from '../pretendCode.ts';
import { IMAGE } from './agents.ts';
import { trialProvider } from './trialProvider.ts';

type Ports = ReturnType<WatchedExecutors['of']>;

const withoutSignIn = (ports: Ports): Ports => {
  const create: ContainerPort['create'] = (order) => ports.containers.create({ ...order, provider: null });
  return { ...ports, containers: { ...ports.containers, create } };
};

class ExecutorsWithoutSignIn extends WatchedExecutors {
  override of(nodeId: string): Ports {
    return withoutSignIn(super.of(nodeId));
  }

  override beforeRecovery(nodeId: string): Ports {
    return withoutSignIn(super.beforeRecovery(nodeId));
  }
}

const [data = '', home = '', stopSeconds = ''] = process.argv.slice(2);
const log = new ConsoleLog();
const clock = new SystemClock();
const open = openDatabase(path.join(data, 'trial.db'));
const projects = new SqliteProjectRepository(open.database);
const starts = new ServerStartGate();
const stop = new StopRequest(starts, Number(stopSeconds) * 1000);

const keep: ServerParts['keepExecutor'] = (isRecovered, id) => {
  const executors = new ExecutorsWithoutSignIn(isRecovered);
  const folders = () => projects.listProjects().map((each) => ({ id: each.id, folder: each.repo_path, worktrees: each.worktrees_root }));
  const start = (signal: AbortSignal) => startExecutor({ ...EXECUTOR_PROGRAM, node: id, data }, signal);
  return {
    executors,
    codeIn: pretendCodeIn,
    ready: executors.connected(1),
    keep: (stopped) => keepExecutor({ id, start, folders, executors, clock, log }, stopped),
  };
};

process.on('SIGTERM', () => stop.askToStop());
const server = await startServer(
  {
    open,
    backups: path.join(data, 'backups'),
    data,
    home,
    code: home,
    commit: null,
    network: { homeAddress: () => '127.0.0.1' },
    flags: flagsFromEnv({}),
    image: IMAGE,
    startId: '',
    logsRequests: false,
    environment: {},
    clock,
    connection: { reaches: () => Promise.resolve(true) },
    holdAwake: () => undefined,
    providers: new Map([['codex', trialProvider]]),
    keepExecutor: keep,
    starts,
    log,
  },
  stop,
  { host: '127.0.0.1', port: 0 },
);
await stop.asked;
const isInOrder = await server.end();
process.exit(isInOrder ? 0 : 3);
