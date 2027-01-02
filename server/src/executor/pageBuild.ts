import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { statSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { text } from 'node:stream/consumers';
import { linesOf, strip } from '../core/lines.ts';

const WAIT_MS = 120_000;
const STOPPING = 'Nightdokk is stopping';

interface PageProgram {
  readonly npm: string;
  readonly frontend: string;
  readonly stopping: AbortSignal;
  readonly waitMs?: number;
}

const isMissing = (error: unknown): boolean => error instanceof Error && 'code' in error && error.code === 'ENOENT';

function killGroup({ pid }: ChildProcess): void {
  try {
    if (pid !== undefined) process.kill(-pid, 'SIGKILL');
  } catch (error) {
    if (!['ESRCH', 'EPERM'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error;
  }
}

async function killWithChildren(child: ChildProcess): Promise<void> {
  const hasEnded = child.exitCode !== null || child.signalCode !== null;
  const ended = hasEnded ? null : once(child, 'exit');
  killGroup(child);
  await ended;
  killGroup(child);
}

async function problemOf({ npm, stopping, waitMs = WAIT_MS }: PageProgram, args: readonly string[]): Promise<string | null> {
  const child = spawn(npm, args, { stdio: ['ignore', 'ignore', 'pipe'], detached: true });
  const { promise: cut, resolve: cutOff } = Promise.withResolvers<string>();
  const stop = (): void => cutOff(STOPPING);
  const timer = setTimeout(() => cutOff(`no answer in ${String(waitMs / 1000)} seconds`), waitMs);
  stopping.addEventListener('abort', stop, { once: true });
  const errors = text(child.stderr);
  errors.catch(() => undefined);
  const closed = once(child, 'close') as Promise<[number | null]>;
  closed.catch(() => undefined);
  try {
    const ended = await Promise.race([closed, cut]);
    if (typeof ended === 'string') {
      await killWithChildren(child);
      return ended;
    }
    if (stopping.aborted) return STOPPING;
    return ended[0] === 0 ? null : (linesOf(strip(await errors)).at(-1) ?? 'no output');
  } catch (error) {
    if (isMissing(error)) return `${npm} is not installed`;
    throw error;
  } finally {
    clearTimeout(timer);
    stopping.removeEventListener('abort', stop);
    child.stderr.destroy();
  }
}

export const pagesBuilder =
  (program: PageProgram) =>
  async (folder: string): Promise<string | null> => {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- our own folder
    if (!statSync(path.join(program.frontend, 'node_modules'), { throwIfNoEntry: false })?.isDirectory()) {
      return 'The site cannot be built because the frontend is not installed. Run npm run setup';
    }
    const build = ['--prefix', program.frontend, 'run', 'build', '--', '--outDir', folder, '--emptyOutDir'];
    const problem = program.stopping.aborted ? STOPPING : await problemOf(program, build);
    return problem === null ? null : `The site could not be built: ${problem}`;
  };
