import path from 'node:path';
import process from 'node:process';
import { parseArgs } from 'node:util';
import { ServerStartGate } from '../app/startGate.ts';
import { SystemClock } from '../app/systemClock.ts';
import { TlsConnection } from '../app/tlsConnection.ts';
import { ExpectedError } from '../core/errors.ts';
import { flagsFromEnv } from '../core/flags.ts';
import type { Log } from '../core/log.ts';
import type { ProviderPort } from '../core/providers.ts';
import { SqliteProjectRepository } from '../database/catalog.ts';
import { NewerDatabaseError, UnknownDatabaseError } from '../database/migrations.ts';
import { type OpenDatabase, openDatabase } from '../database/openDatabase.ts';
import { keepExecutor } from '../executor/keptExecutor.ts';
import { NodeExecutors } from '../executor/nodeExecutors.ts';
import { startExecutor } from '../executor/startExecutor.ts';
import { AntigravityProvider } from '../providers/antigravity.ts';
import { ClaudeProvider } from '../providers/claude.ts';
import { CodexProvider } from '../providers/codex.ts';
import { ConsoleLog } from './consoleLog.ts';
import { type ServerParts, startServer } from './server.ts';
import { databaseFiles, type Environment, logsRequests, projectFolder, required, sessionLimits } from './settings.ts';
import { StopRequest } from './stopRequest.ts';

const RESTART_EXIT_CODE = 75;
const STOP_SECONDS = 60;

interface ServeOptions {
  readonly host: string;
  readonly port: number;
  readonly stopSeconds: number;
}

function wholeNumber(name: string, raw: string | undefined): number {
  if (raw === undefined || !/^\d+$/.test(raw)) throw new ExpectedError(`--${name} needs a whole number`);
  return Number(raw);
}

export function readServeOptions(args: readonly string[]): ServeOptions {
  const { values } = parseArgs({
    args: [...args],
    options: { host: { type: 'string' }, port: { type: 'string' }, 'stop-seconds': { type: 'string', default: String(STOP_SECONDS) } },
  });
  if (values.host === undefined) throw new ExpectedError('--host is missing');
  return { host: values.host, port: wholeNumber('port', values.port), stopSeconds: wholeNumber('stop-seconds', values['stop-seconds']) };
}

const agents = (): ReadonlyMap<string, ProviderPort> =>
  new Map<string, ProviderPort>([
    ['claude', new ClaudeProvider('claude')],
    ['codex', new CodexProvider('codex')],
    ['antigravity', new AntigravityProvider('agy')],
  ]);

class NewNodeExecutors extends NodeExecutors {
  readonly #connected = Promise.withResolvers<undefined>();
  readonly connected = this.#connected.promise;

  override connect(...connection: Parameters<NodeExecutors['connect']>): void {
    super.connect(...connection);
    this.#connected.resolve(undefined);
  }
}

function executorOf(code: string, data: string, { database }: OpenDatabase, log: ConsoleLog): ServerParts['keepExecutor'] {
  const backend = path.join(code, 'backend');
  const projects = new SqliteProjectRepository(database);
  const program = {
    python: path.join(backend, '.venv/bin/python'),
    folder: backend,
    data,
    gitleaksInstaller: path.join(code, 'scripts/security/gitleaks.mjs'),
  };
  return (isRecovered, id) => {
    const executors = new NewNodeExecutors(isRecovered);
    const folders = () => projects.listProjects().map((each) => ({ id: each.id, folder: each.repo_path, worktrees: each.worktrees_root }));
    const start = (signal: AbortSignal) => startExecutor({ ...program, node: id }, signal);
    return { executors, ready: executors.connected, keep: (stopped) => keepExecutor({ id, start, folders, executors, log }, stopped) };
  };
}

function partsFrom(env: Environment, code: string, log: ConsoleLog): Omit<ServerParts, 'starts'> {
  const home = projectFolder(env, code);
  const { database, backups } = databaseFiles(env);
  const image = required(env, 'NIGHTDOKK_SESSION_IMAGE');
  const flags = flagsFromEnv(env);
  sessionLimits(env);
  const open = openDatabase(database);
  const data = path.dirname(database);
  return {
    open,
    backups,
    data,
    home,
    flags,
    image,
    startId: env['NIGHTDOKK_START'] ?? '',
    logsRequests: logsRequests(env),
    environment: env,
    clock: new SystemClock(),
    connection: new TlsConnection(),
    providers: agents(),
    keepExecutor: executorOf(code, data, open, log),
    log,
  };
}

function leaveBy(signal: NodeJS.Signals): void {
  process.removeAllListeners(signal);
  process.kill(process.pid, signal);
}

function listenForSignals(stop: StopRequest, log: Log): { readonly stoppedBy: () => NodeJS.Signals } {
  let first: NodeJS.Signals | null = null;
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
      if (first !== null && signal === 'SIGINT') leaveBy(signal);
      first ??= signal;
      log.info('Nightdokk stops as soon as the work that has begun is done');
      stop.askToStop();
    });
  }
  process.on('SIGUSR1', () => {
    log.info('Nightdokk starts again as soon as the work that has begun is done');
    stop.askToRestart();
  });
  return { stoppedBy: () => first ?? 'SIGTERM' };
}

const isRefusal = (error: unknown): error is Error =>
  error instanceof ExpectedError ||
  error instanceof UnknownDatabaseError ||
  error instanceof NewerDatabaseError ||
  (error instanceof Error && 'code' in error && (error.code === 'EADDRINUSE' || error.code === 'ERR_PARSE_ARGS_UNKNOWN_OPTION'));

export async function serve(args: readonly string[], env: Environment, code: string): Promise<void> {
  const log = new ConsoleLog();
  const starts = new ServerStartGate();
  try {
    const { stopSeconds, ...address } = readServeOptions(args);
    const stop = new StopRequest(starts, stopSeconds * 1000);
    const parts = partsFrom(env, code, log);
    const { stoppedBy } = listenForSignals(stop, log);
    const server = await startServer({ ...parts, starts }, stop, address);
    await stop.asked;
    await server.end();
    if (stop.isRestart) process.exit(RESTART_EXIT_CODE);
    leaveBy(stoppedBy());
  } catch (error) {
    console.error(isRefusal(error) ? error.message : error);
    process.exit(1);
  }
}
