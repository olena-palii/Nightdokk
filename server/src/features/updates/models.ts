import { z } from 'zod';
import type { Time } from '../../core/time.ts';
import type { CommitTitle } from '../../core/updates.ts';

export const UpdateState = z.enum([
  'checking',
  'up_to_date',
  'behind',
  'diverged',
  'local_changes',
  'no_remote',
  'check_failed',
  'unknown_version',
]);
export type UpdateState = z.infer<typeof UpdateState>;

export const ChangeKind = z.enum(['page', 'code', 'migration', 'packages', 'image', 'start_scripts']);
export type ChangeKind = z.infer<typeof ChangeKind>;

const SHORT_COMMIT = 7;
const NEVER_RUNS =
  /^(docs|reports|\.github|\.claude|backend\/(tests|models)|frontend\/(e2e|src\/test)|server\/(moved|stories|src\/test))\/|\.md$|\.test\.\w+$/;
const MIGRATION = /^server\/src\/database\/migrations\/[^/]+\.sql$/;
const PACKAGES: ReadonlySet<string> = new Set([
  'backend/uv.lock',
  'backend/.python-version',
  'frontend/package-lock.json',
  'server/package-lock.json',
]);

function kindOf(path: string, startScripts: readonly string[]): ChangeKind | null {
  if (startScripts.includes(path)) return null;
  if (PACKAGES.has(path)) return 'packages';
  if (path.startsWith('containers/')) return 'image';
  if (MIGRATION.test(path)) return 'migration';
  if (NEVER_RUNS.test(path)) return null;
  return path.startsWith('frontend/') ? 'page' : 'code';
}

interface Started {
  readonly startScripts?: readonly string[];
  readonly startsAgain?: boolean;
}

export function kindsOf(paths: readonly string[], { startScripts = [], startsAgain = false }: Started = {}): ChangeKind[] {
  const found = new Set(paths.map((path) => kindOf(path, startScripts)));
  if (startsAgain) found.add('start_scripts');
  return ChangeKind.options.filter((kind) => found.has(kind));
}

export interface MissingCommit {
  readonly commit: string;
  readonly short_commit: string;
  readonly title: string;
}

export const shortCommit = (commit: string): string => commit.slice(0, SHORT_COMMIT);

export const listed = (commits: readonly CommitTitle[]): MissingCommit[] =>
  commits.map(({ commit, title }) => ({ commit, short_commit: shortCommit(commit), title }));

export interface UpdateStatus {
  readonly state: UpdateState;
  readonly commit: string | null;
  readonly short_commit: string | null;
  readonly has_local_changes: boolean;
  readonly ahead: number;
  readonly behind: number;
  readonly missing: readonly MissingCommit[];
  readonly brings: readonly ChangeKind[];
  readonly keeps_running: boolean;
  readonly checked_at: Time | null;
}
