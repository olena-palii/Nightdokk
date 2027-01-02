import type { Executor, Executors, ExecutorsForRecovery, SecretSearchPort, WorkspacePort } from '../../core/executor.ts';
import type { ClockPort } from '../../core/providers.ts';
import { PretendContainers } from './pretendContainers.ts';
import { PretendFiles } from './pretendFiles.ts';
import { PretendGit } from './pretendGit.ts';
import { PretendGitHub } from './pretendGitHub.ts';
import { PretendRequests } from './pretendRequests.ts';

export const secretsIn = (workspaces: WorkspacePort): SecretSearchPort => ({
  isReady: () => Promise.resolve(true),
  findInBranch: async (order) => ({ head: (await workspaces.addedByBranch(order)).head, secrets: [] }),
  findInTexts: () => Promise.resolve([]),
});

export class PretendExecutor implements Executors, ExecutorsForRecovery {
  readonly requests = new PretendRequests();
  readonly containers = new PretendContainers(this.requests);
  readonly git: PretendGit;
  readonly github: PretendGitHub;
  readonly #files = new PretendFiles();
  readonly #executor: Executor;

  constructor(home: string, clock: ClockPort) {
    this.git = new PretendGit(this.requests, home);
    this.github = new PretendGitHub(this.requests, this.git, clock);
    const { port: containers, node } = this.containers;
    const { workspaces, projects, remoteGit } = this.git;
    const [files, github] = [this.#files.port, this.github.port];
    this.#executor = { node, containers, projects, workspaces, files, secrets: secretsIn(workspaces), remoteGit, github };
  }

  of(): Executor {
    return this.#executor;
  }

  beforeRecovery(): Executor {
    return this.#executor;
  }

  commit(containerId: string, subject: string): void {
    this.git.commit(this.containers.running(containerId).order.workspace, subject);
  }

  answer(containerId: string, texts: readonly string[]): void {
    const { owner, command } = this.containers.running(containerId).order;
    this.#files.answer(owner.id, command.at(-1) ?? '', texts);
  }
}
