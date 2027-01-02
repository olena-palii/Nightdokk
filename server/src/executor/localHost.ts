import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { connect } from 'node:net';
import { constants } from 'node:os';
import path from 'node:path';
import { text } from 'node:stream/consumers';
import type { Command, Completed, HostProbe } from '../core/host.ts';

const WAIT_MS = 120_000;
const CONNECT_MS = 1000;
const NOT_INSTALLED = 127;
const NO_ANSWER = 124;

type Ended = [code: number | null, signal: NodeJS.Signals | null];

export const isMissing = (error: unknown): boolean => error instanceof Error && 'code' in error && error.code === 'ENOENT';

const exitCodeOf = ([code, signal]: Ended): number => code ?? (signal === null ? 0 : -constants.signals[signal]);

const withPlainLineEnds = (output: string): string => output.replace(/\r\n?/g, '\n');

async function accepts(host: string, port: number): Promise<boolean> {
  const socket = connect({ host, port });
  try {
    await once(socket, 'connect', { signal: AbortSignal.timeout(CONNECT_MS) });
    return true;
  } catch {
    return false;
  } finally {
    socket.on('error', () => undefined).destroy();
  }
}

export class LocalHost implements HostProbe {
  readonly #waitMs: number;

  constructor(waitMs = WAIT_MS) {
    this.#waitMs = waitMs;
  }

  async run([program, ...args]: Command): Promise<Completed> {
    if (path.basename(program) === 'git' && args.join(' ') !== '--version') {
      throw new Error('Run git through the executor, not LocalHost');
    }
    const child = spawn(program, args, { stdio: ['inherit', 'pipe', 'pipe'] });
    const outputs = Promise.all([text(child.stdout), text(child.stderr)]);
    outputs.catch(() => undefined);
    const closed = once(child, 'close') as Promise<Ended>;
    closed.catch(() => undefined);
    const { promise: late, resolve: giveUp } = Promise.withResolvers<null>();
    const timer = setTimeout(() => giveUp(null), this.#waitMs);
    try {
      const ended = await Promise.race([closed, late]);
      if (ended === null) {
        child.kill('SIGKILL');
        child.stdout.destroy();
        child.stderr.destroy();
        return { exitCode: NO_ANSWER, stdout: '', stderr: `no answer in ${String(this.#waitMs / 1000)} seconds` };
      }
      const [stdout, stderr] = await outputs;
      return { exitCode: exitCodeOf(ended), stdout: withPlainLineEnds(stdout), stderr: withPlainLineEnds(stderr) };
    } catch (error) {
      if (isMissing(error)) return { exitCode: NOT_INSTALLED, stdout: '', stderr: `${program} is not installed` };
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  async isListening(port: number): Promise<boolean> {
    return (await accepts('127.0.0.1', port)) || (await accepts('::1', port));
  }
}
