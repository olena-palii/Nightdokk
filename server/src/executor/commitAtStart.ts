import { execFileSync } from 'node:child_process';
import process from 'node:process';
import type { Log } from '../core/log.ts';
import { CommitSha } from '../core/project.ts';

const WAIT_MS = 10_000;
const CHOOSES_REPOSITORY: ReadonlySet<string> = new Set([
  'GIT_ALTERNATE_OBJECT_DIRECTORIES',
  'GIT_COMMON_DIR',
  'GIT_DIR',
  'GIT_INDEX_FILE',
  'GIT_NAMESPACE',
  'GIT_OBJECT_DIRECTORY',
  'GIT_REPLACE_REF_BASE',
  'GIT_SHALLOW_FILE',
  'GIT_WORK_TREE',
]);
const COMMAND = ['--no-replace-objects', '--git-dir=.git', '--work-tree=.', 'rev-parse', '--verify', 'HEAD^{commit}'];

export function commitAtStart(code: string, log: Pick<Log, 'warning'>): string | null {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !CHOOSES_REPOSITORY.has(name)));
  try {
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- Nightdokk uses the Git of the user, as requireGit checks
    const head = execFileSync('git', COMMAND, { cwd: code, env, encoding: 'utf8', timeout: WAIT_MS, stdio: ['ignore', 'pipe', 'pipe'] });
    const commit = CommitSha.safeParse(head.trim());
    if (!commit.success) throw new Error('its commit does not have 40 hex digits');
    return commit.data;
  } catch (error) {
    log.warning(`The running version of Nightdokk is unknown: ${(error as Error).message}`);
    return null;
  }
}
