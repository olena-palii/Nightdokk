import { createHash } from 'node:crypto';
import type { Place, ProjectFolderPort, WorkspacePort } from '../../core/executor.ts';
import { VcsError } from '../../core/errors.ts';
import type { Ask } from './pretendRequests.ts';

interface Workspace {
  readonly branch: string;
  head: string;
}

const commitOf = (text: string): string => createHash('sha1').update(text).digest('hex');
const keyOf = ({ kind, id }: Place): string => `${kind} ${id}`;

export class PretendGit {
  readonly #ask: Ask;
  readonly #home: string;
  readonly #workspaces = new Map<string, Workspace>();
  readonly #fetched = new Set([commitOf('Begin')]);
  #commits = 0;

  constructor(ask: Ask, home: string) {
    this.#ask = ask;
    this.#home = home;
  }

  commit(workspace: Place): void {
    this.#commits += 1;
    this.#at(workspace).head = commitOf(`commit ${String(this.#commits)}`);
  }

  #at(workspace: Place): Workspace {
    const found = this.#workspaces.get(keyOf(workspace));
    if (found === undefined) throw new VcsError(`The workspace of ${keyOf(workspace)} does not exist`);
    return found;
  }

  #create(workspace: Place, created: Workspace): void {
    if (this.#workspaces.has(keyOf(workspace))) throw new VcsError(`The workspace of ${keyOf(workspace)} already exists`);
    this.#workspaces.set(keyOf(workspace), created);
  }

  readonly workspaces: WorkspacePort = {
    clone: ({ workspace, branch }) =>
      this.#ask('clone', { workspace: workspace.id, branch }, () => this.#create(workspace, { branch, head: commitOf('Begin') })),
    cloneCommit: ({ workspace, commit }) =>
      this.#ask('clone_commit', { check: workspace.id, commit }, () => this.#create(workspace, { branch: '', head: commit })),
    look: (workspace) => {
      const exists = this.#workspaces.has(keyOf(workspace));
      return Promise.resolve({ exists, folder: exists ? `/pretend/${workspace.id}/workspace` : null });
    },
    hasUncommittedChanges: () => Promise.resolve(false),
    remove: (workspace) => {
      this.#workspaces.delete(keyOf(workspace));
      return Promise.resolve();
    },
    fetchBranch: ({ workspace, branch }) =>
      this.#ask('fetch', { workspace: workspace.id, branch }, () => {
        const { head } = this.#at(workspace);
        const changed = !this.#fetched.has(head);
        this.#fetched.add(head);
        return { changed, head };
      }),
    addedByBranch: ({ workspace }) => Promise.resolve({ head: this.#at(workspace).head, texts: [] }),
  };

  readonly projects: ProjectFolderPort = {
    setFolder: () => Promise.resolve(),
    lookAt: () => Promise.resolve({ exists: true, readable: true }),
    listWorktrees: () => Promise.resolve([{ path: this.#home, branch: 'main', head_sha: commitOf('Begin') }]),
    worktreeStatuses: () => Promise.resolve([{ path: this.#home, branch: 'main', head_sha: commitOf('Begin'), is_dirty: false }]),
    remoteUrl: () => Promise.resolve(null),
    manifestNames: () => Promise.resolve([]),
  };
}
