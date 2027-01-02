import { createHash } from 'node:crypto';
import type { Place, ProjectFolderPort, ProjectPlace, RemoteGitPort, WorkspacePort } from '../../core/executor.ts';
import { VcsError } from '../../core/errors.ts';
import type { PretendRequests } from './pretendRequests.ts';

const ORIGIN = 'https://github.com/someone/project.git';

interface Workspace {
  readonly branch: string;
  head: string;
}

interface Commit {
  readonly parent: string | null;
  readonly subject: string;
}

const commitOf = (text: string): string => createHash('sha1').update(text).digest('hex');
const keyOf = ({ kind, id }: Place): string => `${kind} ${id}`;
const inCopy = ({ folder }: ProjectPlace): { project?: 'copy' } => (folder === 'copy' ? { project: 'copy' } : {});

function requireOrigin(url: string): void {
  if (url !== ORIGIN) throw new Error(`${url} is not the project of the story`);
}

export class PretendGit {
  readonly #requests: PretendRequests;
  readonly #home: string;
  readonly #workspaces = new Map<string, Workspace>();
  readonly #commits = new Map<string, Commit>([[commitOf('Begin'), { parent: null, subject: 'Begin' }]]);
  readonly #fetched = new Set([commitOf('Begin')]);
  readonly #pushed = new Map<string, string>();
  readonly #copies = new Map<string, string>();
  #owners = commitOf('Begin');
  #main: string | null = null;
  #isOrigin = false;

  constructor(requests: PretendRequests, home: string) {
    this.#requests = requests;
    this.#home = home;
  }

  setOrigin(isGitHub: boolean): void {
    this.#isOrigin = isGitHub;
    if (!isGitHub || this.#main !== null) return;
    this.#main = this.#owners;
    this.#owners = this.#commitOn(this.#owners, 'Unfinished work of the owner');
  }

  moveMainOn(subject: string): void {
    this.#main = this.#commitOn(this.#newestMain(), subject);
  }

  commit(workspace: Place, subject: string): void {
    const found = this.#at(workspace);
    found.head = this.#commitOn(found.head, subject);
  }

  pushed(branch: string): string {
    const tip = this.#pushed.get(branch);
    if (tip === undefined) throw new Error(`GitHub has no branch ${branch}`);
    return tip;
  }

  #commitOn(parent: string, subject: string): string {
    const commit = commitOf(`commit ${String(this.#commits.size)}`);
    this.#commits.set(commit, { parent, subject });
    return commit;
  }

  #newestMain(): string {
    if (this.#main === null) throw new Error('The project is not on GitHub');
    return this.#main;
  }

  #mainOf({ id, folder }: ProjectPlace): string {
    if (folder === 'owner') return this.#owners;
    const main = this.#copies.get(id);
    if (main === undefined) throw new VcsError(`There is no copy of the project ${id}`);
    return main;
  }

  #history(newest: string): string[] {
    const history: string[] = [];
    for (let commit: string | null = newest; commit !== null; commit = this.#commits.get(commit)?.parent ?? null) history.push(commit);
    return history;
  }

  #missingIn(known: string, newest: string): string[] {
    const has = new Set(this.#history(known));
    return this.#history(newest).filter((commit) => !has.has(commit));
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

  #push(branch: string, commit: string): boolean {
    const tip = this.#pushed.get(branch);
    if (tip !== undefined && !this.#history(commit).includes(tip)) return false;
    this.#pushed.set(branch, commit);
    return true;
  }

  readonly workspaces: WorkspacePort = {
    clone: ({ project, workspace, branch }) =>
      this.#requests.ask('clone', { workspace: workspace.id, branch, ...inCopy(project) }, () => {
        const head = this.#mainOf(project);
        this.#create(workspace, { branch, head });
        this.#fetched.add(head);
      }),
    cloneCommit: ({ workspace, commit }) =>
      this.#requests.ask('clone_commit', { check: workspace.id, commit }, () => this.#create(workspace, { branch: '', head: commit })),
    look: (workspace) => {
      const exists = this.#workspaces.has(keyOf(workspace));
      return Promise.resolve({ exists, folder: exists ? `/pretend/${workspace.id}/workspace` : null });
    },
    hasUncommittedChanges: () => Promise.resolve(false),
    remove: (workspace) => {
      this.#workspaces.delete(keyOf(workspace));
      return Promise.resolve();
    },
    fetchBranch: ({ project, workspace, branch }) =>
      this.#requests.ask('fetch', { workspace: workspace.id, branch, ...inCopy(project) }, () => {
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
    listWorktrees: () => Promise.resolve([{ path: this.#home, branch: 'main', head_sha: this.#owners }]),
    worktreeStatuses: () => Promise.resolve([{ path: this.#home, branch: 'main', head_sha: this.#owners, is_dirty: false }]),
    remoteUrl: ({ folder }) => Promise.resolve(folder === 'copy' || this.#isOrigin ? ORIGIN : null),
    manifestNames: () => Promise.resolve([]),
  };

  readonly remoteGit: RemoteGitPort = {
    push: async ({ url, branch, commit }) => {
      requireOrigin(url);
      return this.#requests.askGitHub('push', { url, branch, commit }, () => this.#push(branch, commit));
    },
    refreshCopy: async ({ project, url, base }) => {
      requireOrigin(url);
      await this.#requests.askGitHub('refresh_copy', { project, base, url }, () => void this.#copies.set(project, this.#newestMain()));
    },
    newSubjects: async (project, commit) => {
      await Promise.resolve();
      const added = this.#missingIn(this.#mainOf(project), commit).reverse();
      return added.map((each) => this.#commits.get(each)?.subject ?? '');
    },
    hasWork: async (project, commit) => {
      await Promise.resolve();
      return this.#missingIn(this.#mainOf(project), commit).length > 0;
    },
    writeNewestBase: async ({ project, base, known, name }) => {
      await Promise.resolve();
      const commit = this.#mainOf({ id: project, folder: 'copy' });
      const isNew = this.#missingIn(known, commit).length > 0;
      const subject = this.#commits.get(commit)?.subject;
      if (isNew) this.#requests.writeDown('newest_base', { name, ref: `refs/remotes/origin/${base}`, subject });
      return isNew;
    },
  };
}
