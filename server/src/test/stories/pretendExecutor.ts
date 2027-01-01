import type {
  Executor,
  Executors,
  ExecutorsForRecovery,
  GitHubPort,
  RemoteGitPort,
  SecretSearchPort,
  SessionFilesPort,
  WorkspacePort,
} from '../../core/executor.ts';
import { PretendContainers } from './pretendContainers.ts';
import { PretendGit } from './pretendGit.ts';
import { PretendRequests } from './pretendRequests.ts';

const nothing = (): Promise<void> => Promise.resolve();

const notPretended = (name: string) => (): Promise<never> => Promise.reject(new Error(`No story uses ${name} yet, so nothing pretends it`));

const files: SessionFilesPort = {
  createFolders: nothing,
  copyArtifacts: nothing,
  deleteArtifacts: nothing,
  startCheck: nothing,
  createCheckArtifacts: nothing,
  deleteCheck: nothing,
  readArtifact: notPretended('readArtifact'),
  writeAttachment: notPretended('writeAttachment'),
  removeAttachment: notPretended('removeAttachment'),
};

const secretsIn = (workspaces: WorkspacePort): SecretSearchPort => ({
  isReady: () => Promise.resolve(true),
  findInBranch: async (order) => ({ head: (await workspaces.addedByBranch(order)).head, secrets: [] }),
  findInTexts: () => Promise.resolve([]),
});

const remoteGit: RemoteGitPort = {
  push: notPretended('push'),
  newSubjects: notPretended('newSubjects'),
  hasWork: notPretended('hasWork'),
  refreshCopy: notPretended('refreshCopy'),
  writeNewestBase: notPretended('writeNewestBase'),
};

const github: GitHubPort = {
  read: notPretended('github.read'),
  find: notPretended('github.find'),
  open: notPretended('github.open'),
  close: notPretended('github.close'),
  reopen: notPretended('github.reopen'),
  merge: notPretended('github.merge'),
  rerun: notPretended('github.rerun'),
  log: notPretended('github.log'),
  comments: notPretended('github.comments'),
  answer: notPretended('github.answer'),
  setResolved: notPretended('github.setResolved'),
};

export class PretendExecutor implements Executors, ExecutorsForRecovery {
  readonly requests = new PretendRequests();
  readonly containers = new PretendContainers(this.requests);
  readonly #git: PretendGit;
  readonly #executor: Executor;

  constructor(home: string) {
    this.#git = new PretendGit(this.requests.ask, home);
    const { port: containers, node } = this.containers;
    const { workspaces, projects } = this.#git;
    this.#executor = { node, containers, projects, workspaces, files, secrets: secretsIn(workspaces), remoteGit, github };
  }

  of(): Executor {
    return this.#executor;
  }

  beforeRecovery(): Executor {
    return this.#executor;
  }

  commit(containerId: string): void {
    this.#git.commit(this.containers.running(containerId).order.workspace);
  }
}
