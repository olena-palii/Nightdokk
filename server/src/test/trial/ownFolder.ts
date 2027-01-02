import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process, { kill } from 'node:process';

export function isRunning(pid: number | undefined): boolean {
  if (pid === undefined) return false;
  try {
    kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export function ownFolder(): string {
  const folder = path.join(realpathSync(tmpdir()), 'nightdokk-trial');
  mkdirSync(folder, { recursive: true });
  const owner = path.join(folder, 'pid');
  let earlier: number | undefined;
  try {
    earlier = Number(readFileSync(owner, 'utf8'));
  } catch {
    earlier = undefined;
  }
  if (isRunning(earlier)) throw new Error(`Another trial runs already, as process ${String(earlier)}`);
  writeFileSync(owner, String(process.pid));
  return folder;
}
