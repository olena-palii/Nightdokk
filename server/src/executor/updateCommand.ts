import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, open, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { env } from 'node:process';
import { UpdateCommandError } from '../core/errors.ts';
import { strip } from '../core/lines.ts';

const WAIT_MS = 20_000;
const COMMAND = ['scripts/run.mjs', 'update', '--here'];

interface UpdateProgram {
  readonly node: string;
  readonly code: string;
  readonly waitMs?: number;
}

interface Output {
  readonly descriptor: number;
  read(): Promise<string>;
}

async function withOutput<T>(use: (output: Output) => Promise<T>): Promise<T> {
  const folder = await mkdtemp(path.join(tmpdir(), 'nightdokk-update-'));
  try {
    const file = path.join(folder, 'output');
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- our own folder
    const handle = await open(file, 'w');
    try {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- our own folder
      return await use({ descriptor: handle.fd, read: () => readFile(file, 'utf8') });
    } finally {
      await handle.close();
    }
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

const seconds = (milliseconds: number): string => `${String(milliseconds / 1000)} seconds`;

function saysSomething(child: ChildProcess, waitMs: number): Promise<boolean | null> {
  const { promise, resolve, reject } = Promise.withResolvers<boolean | null>();
  const timer = setTimeout(() => resolve(null), waitMs);
  child.on('error', reject);
  child.stdout?.once('data', () => resolve(true));
  child.stdout?.once('end', () => resolve(false));
  return promise.finally(() => {
    clearTimeout(timer);
    child.stdout?.destroy();
  });
}

export class NodeUpdateCommand {
  readonly #node: string;
  readonly #code: string;
  readonly #waitMs: number;

  constructor({ node, code, waitMs = WAIT_MS }: UpdateProgram) {
    this.#node = node;
    this.#code = code;
    this.#waitMs = waitMs;
  }

  async status(): Promise<string> {
    try {
      return await withOutput((said) => this.#readStatus(said));
    } catch (error) {
      throw new UpdateCommandError(`The state of the update cannot be read: ${(error as Error).message}`, { cause: error });
    }
  }

  async start(running: string): Promise<string | null> {
    try {
      return await withOutput((problem) => this.#begin(running, problem));
    } catch (error) {
      if (error instanceof UpdateCommandError) throw error;
      throw new UpdateCommandError(`npm run update did not start: ${(error as Error).message}`, { cause: error });
    }
  }

  async #readStatus(said: Output): Promise<string> {
    const child = spawn(this.#node, [...COMMAND, '--status'], {
      cwd: this.#code,
      stdio: ['ignore', said.descriptor, 'ignore'],
      timeout: this.#waitMs,
      killSignal: 'SIGKILL',
    });
    const [code] = (await once(child, 'exit')) as [number | null];
    if (child.killed) throw new Error(`no answer in ${seconds(this.#waitMs)}`);
    if (code !== 0) throw new Error(`the command ended with ${code === null ? 'a signal' : `exit code ${String(code)}`}`);
    return said.read();
  }

  async #begin(running: string, problem: Output): Promise<string | null> {
    const child = spawn(this.#node, [...COMMAND, '--running', running], {
      cwd: this.#code,
      stdio: ['ignore', 'pipe', problem.descriptor],
      env: { ...env, NODE_NO_WARNINGS: '1' },
      detached: true,
    });
    child.unref();
    const hasBegun = await saysSomething(child, this.#waitMs);
    if (hasBegun === null) {
      throw new UpdateCommandError(`npm run update is silent for ${seconds(this.#waitMs)}. It may still begin`);
    }
    return hasBegun ? null : strip(await problem.read()) || 'The update did not begin';
  }
}
