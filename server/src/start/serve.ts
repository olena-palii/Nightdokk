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
import { openDatabase } from '../database/openDatabase.ts';
import { commitAtStart } from '../executor/commitAtStart.ts';
import { keepExecutor } from '../executor/keptExecutor.ts';
import { NodeExecutors } from '../executor/nodeExecutors.ts';
import { SleepGuard } from '../executor/sleepGuard.ts';
import { startExecutor } from '../executor/startExecutor.ts';
import { AntigravityProvider } from '../providers/antigravity.ts';
import { ClaudeProvider } from '../providers/claude.ts';
import { CodexProvider } from '../providers/codex.ts';
import { homeAddress } from '../features/network-site/homeAddress.ts';
import { ConsoleLog } from './consoleLog.ts';
import type { Network } from './remote.ts';
import { type ServerParts, startServer } from './server.ts';
import {
  databaseFiles,
  type Environment,
  logsRequests,
  projectFolder,
  requireGit,
  required,
  sessionLimits,
  startScripts,
} from './settings.ts';
import { StopRequest } from './stopRequest.ts';

const RESTART_EXIT_CODE = 75;
const STOP_SECONDS = 60;
const OWN_ADDRESSES: readonly string[] = ['127.0.0.1', '::1', 'localhost'];
const REFUSED_ADDRESSES: readonly unknown[] = ['EADDRINUSE', 'EADDRNOTAVAIL'];

interface ServeOptions {
  readonly host: string;
  readonly port: number;
  readonly stopSeconds: number;
  readonly python: string | undefined;
}

function wholeNumber(name: string, raw: string | undefined): number {
  if (raw === undefined || !/^\d+$/.test(raw)) throw new ExpectedError(`--${name} needs a whole number`);
  return Number(raw);
}

function portOf(raw: string | undefined): number {
  const port = wholeNumber('port', raw);
  if (port > 65_535) throw new ExpectedError(`--port needs the number of a port, got ${String(port)}`);
  return port;
}

export function readServeOptions(args: readonly string[]): ServeOptions {
  const { values } = parseArgs({
    args: [...args],
    options: {
      host: { type: 'string' },
      port: { type: 'string' },
      'stop-seconds': { type: 'string', default: String(STOP_SECONDS) },
      python: { type: 'string' },
    },
  });
  if (values.host === undefined) throw new ExpectedError('--host is missing');
  if (!OWN_ADDRESSES.includes(values.host)) {
    throw new ExpectedError(`--host must be an address of this computer (${OWN_ADDRESSES.join(', ')}), got ${values.host}`);
  }
  return {
    host: values.host === 'localhost' ? '127.0.0.1' : values.host,
    port: portOf(values.port),
    stopSeconds: wholeNumber('stop-seconds', values['stop-seconds']),
    python: values.python,
  };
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

type Kept = Pick<ServerParts, 'open' | 'clock'> & { readonly log: Log };

interface Code {
  readonly code: string;
  readonly python: string | undefined;
}

function executorOf({ code, python }: Code, data: string, { open, clock, log }: Kept): ServerParts['keepExecutor'] {
  const backend = path.join(code, 'backend');
  const projects = new SqliteProjectRepository(open.database);
  const program = {
    python: python ?? path.join(backend, '.venv/bin/python'),
    folder: backend,
    data,
    gitleaksInstaller: path.join(code, 'scripts/security/gitleaks.mjs'),
  };
  return (isRecovered, id) => {
    const executors = new NewNodeExecutors(isRecovered);
    const folders = () => projects.listProjects().map((each) => ({ id: each.id, folder: each.repo_path, worktrees: each.worktrees_root }));
    const start = (signal: AbortSignal) => startExecutor({ ...program, node: id }, signal);
    return {
      executors,
      codeIn: (folder) => executors.of(id).codeIn(folder),
      ready: executors.connected,
      keep: (stopped) => keepExecutor({ id, start, folders, executors, clock, log }, stopped),
    };
  };
}

function partsFrom(env: Environment, own: Code, log: ConsoleLog): Omit<ServerParts, 'starts' | 'network'> {
  const { code } = own;
  const home = projectFolder(env, code);
  const { database, backups } = databaseFiles(env);
  const image = required(env, 'NIGHTDOKK_SESSION_IMAGE');
  const flags = flagsFromEnv(env);
  sessionLimits(env);
  startScripts(env);
  requireGit(env);
  const clock = new SystemClock();
  const open = openDatabase(database);
  const data = path.dirname(database);
  const guard = new SleepGuard(process.platform, log);
  return {
    open,
    backups,
    data,
    home,
    code,
    commit: commitAtStart(code, log),
    flags,
    image,
    startId: env['NIGHTDOKK_START'] ?? '',
    logsRequests: logsRequests(env),
    environment: env,
    clock,
    connection: new TlsConnection(),
    holdAwake: (isAwake) => guard.hold(isAwake),
    providers: agents(),
    keepExecutor: executorOf(own, data, { open, clock, log }),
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
    if (!stop.signal.aborted) log.info('Nightdokk starts again as soon as the work that has begun is done');
    stop.askToRestart();
  });
  return { stoppedBy: () => first ?? 'SIGTERM' };
}

const isRefusal = (error: unknown): error is Error =>
  error instanceof ExpectedError ||
  error instanceof UnknownDatabaseError ||
  error instanceof NewerDatabaseError ||
  (error instanceof Error &&
    'code' in error &&
    (REFUSED_ADDRESSES.includes(error.code) || String(error.code).startsWith('ERR_PARSE_ARGS')));

export async function serve(args: readonly string[], env: Environment, code: string, network: Network = { homeAddress }): Promise<void> {
  const log = new ConsoleLog();
  const starts = new ServerStartGate();
  try {
    const { stopSeconds, python, ...address } = readServeOptions(args);
    const stop = new StopRequest(starts, stopSeconds * 1000);
    const parts = partsFrom(env, { code, python }, log);
    const { stoppedBy } = listenForSignals(stop, log);
    const server = await startServer({ ...parts, starts, network }, stop, address);
    await stop.asked;
    await server.end();
    if (stop.isRestart) process.exit(RESTART_EXIT_CODE);
    leaveBy(stoppedBy());
  } catch (error) {
    console.error(isRefusal(error) ? error.message : error);
    process.exit(1);
  }
}
