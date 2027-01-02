import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { devNull } from 'node:os';
import path from 'node:path';
import { env } from 'node:process';
import { onTestFinished, vi } from 'vitest';
import { NodeExecutors } from '../executor/nodeExecutors.ts';
import { startExecutor } from '../executor/startExecutor.ts';
import { EXECUTOR_PROGRAM } from './executorProgram.ts';
import { temporaryFolder } from './storedSession.ts';

const IDENTITY = ['-c', 'user.name=Test', '-c', 'user.email=test@nightdokk.local'];

export function onPath(name: string): string {
  const folder = (env.PATH ?? '').split(path.delimiter).find((each) => existsSync(path.join(each, name)));
  if (folder === undefined) throw new Error(`${name} is not on PATH`);
  return path.join(folder, name);
}

export const run = (cwd: string, program: string, ...args: string[]): string =>
  execFileSync(onPath(program), args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

export const git = (cwd: string, ...args: string[]): string => run(cwd, 'git', ...IDENTITY, ...args);

export function withoutOwnGitSettings(): void {
  vi.stubEnv('GIT_CONFIG_GLOBAL', devNull);
  vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
  onTestFinished(() => {
    vi.unstubAllEnvs();
  });
}

export function programsOnPath(programs: Record<string, string>): string {
  const folder = temporaryFolder();
  for (const [name, text] of Object.entries(programs)) {
    const program = path.join(folder, name);
    writeFileSync(program, text);
    chmodSync(program, 0o755);
  }
  vi.stubEnv('PATH', `${folder}${path.delimiter}${env.PATH ?? ''}`);
  onTestFinished(() => {
    vi.unstubAllEnvs();
  });
  return folder;
}

export function repository(folder = temporaryFolder()): string {
  mkdirSync(folder, { recursive: true });
  git(folder, 'init', '-q', '-b', 'main');
  writeFileSync(path.join(folder, 'README.md'), 'first\n');
  git(folder, 'add', '.');
  git(folder, 'commit', '-q', '-m', 'initial');
  return folder;
}

export async function startedNode(
  node = EXECUTOR_PROGRAM.node,
  executors = new NodeExecutors(() => true),
  search: { gitleaksInstaller?: string } = {},
) {
  const data = temporaryFolder();
  const program = await startExecutor({ ...EXECUTOR_PROGRAM, ...search, node, data });
  onTestFinished(program.stop);
  executors.connect(node, program.connection);
  return { ...executors.of(node), ...program, data };
}
