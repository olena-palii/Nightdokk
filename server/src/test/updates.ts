import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { NodeExecutors } from '../executor/nodeExecutors.ts';
import { type UpdateParts, Updates } from '../features/updates/updates.ts';
import { newLog, pretendClock } from './devices.ts';
import { git } from './realExecutor.ts';
import { temporaryFolder } from './storedSession.ts';

export const START_SCRIPTS = { 'scripts/run.mjs': null };

export function commitFile(folder: string, name: string, text: string): string {
  const file = path.join(folder, name);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
  git(folder, 'add', '--all');
  return commitTitled(folder, name);
}

export function commitTitled(folder: string, title: string): string {
  git(folder, 'commit', '--quiet', '--allow-empty', '--message', title);
  return git(folder, 'rev-parse', 'HEAD');
}

export function checkouts() {
  const root = temporaryFolder();
  const [origin, installed] = [path.join(root, 'origin'), path.join(root, 'installed')];
  mkdirSync(origin);
  git(origin, 'init', '--quiet', '-b', 'main');
  commitFile(origin, 'code.py', 'first\n');
  git(root, 'clone', '--quiet', origin, installed);
  return { root, origin, installed };
}

type CodeIn = ReturnType<NodeExecutors['of']>['codeIn'];

export async function updatesOf(code: UpdateParts['code'], parts: Partial<UpdateParts> = {}) {
  const [clock, log] = [pretendClock(), newLog()];
  const stopping = new AbortController();
  const commit = code === null || 'commit' in parts ? null : await code.commit().catch(() => null);
  const ofServer = { commit, clock, log, stopping: stopping.signal };
  const updates = new Updates({ code, startScripts: START_SCRIPTS, pageVersion: null, ...ofServer, ...parts });
  return { updates, clock, log, stopping };
}

export async function checkedStatus(codeIn: CodeIn, folder: string) {
  const { updates } = await updatesOf(codeIn(folder));
  await updates.checkIfDue();
  return updates.status();
}
