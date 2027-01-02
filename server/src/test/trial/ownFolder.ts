import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process, { kill } from 'node:process';
import { OwnPodman } from './ownPodman.ts';

const DATA = { executor: 'data', server: 'server-data' } as const;

export const dataIn = (folder: string, trial: keyof typeof DATA): string => path.join(folder, DATA[trial]);

export function newLogFile(): string {
  const folder = path.join(realpathSync(tmpdir()), 'nightdokk-trial-logs', new Date().toISOString().replaceAll(':', '-'));
  mkdirSync(folder, { recursive: true });
  return path.join(folder, 'server.log');
}

export function isRunning(pid: number | undefined): boolean {
  if (pid === undefined) return false;
  try {
    kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

interface Found {
  readonly pid: number;
  readonly command: string;
}

export function processesWith(words: readonly string[]): Found[] {
  const all = execFileSync('/bin/ps', ['-axo', 'pid=,command='], { encoding: 'utf8' }).split('\n');
  const mine = all.filter((line) => words.some((word) => line.includes(word)));
  return mine.map((line) => ({ pid: Number.parseInt(line, 10), command: line.trim().slice(0, 150) }));
}

export function endProcesses(words: readonly string[]): Found[] {
  const left = processesWith(words);
  for (const { pid } of left) {
    try {
      kill(pid, 'SIGKILL');
    } catch {
      continue;
    }
  }
  return left;
}

function earlierOwner(file: string): number | undefined {
  try {
    return Number(readFileSync(file, 'utf8'));
  } catch {
    return undefined;
  }
}

export function ownFolder(): string {
  const folder = path.join(realpathSync(tmpdir()), 'nightdokk-trial');
  const owner = path.join(folder, 'pid');
  const earlier = earlierOwner(owner);
  if (isRunning(earlier)) throw new Error(`Another trial runs already, as process ${String(earlier)}`);
  while (endProcesses([`${folder}/`]).length > 0) execFileSync('/bin/sleep', ['0.2']);
  for (const trial of ['executor', 'server'] as const) new OwnPodman(dataIn(folder, trial)).remove();
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  writeFileSync(owner, String(process.pid));
  return folder;
}
