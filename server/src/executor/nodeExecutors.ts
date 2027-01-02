import { NodeUnavailableError } from '../core/errors.ts';
import type { ContainerPort, Executor } from '../core/executor.ts';
import type { CodeRepository } from '../core/updates.ts';
import { type Ask, unlessStopped } from './ask.ts';
import { codeRepository } from './codeRepository.ts';
import type { Connection } from './connection.ts';
import { containers } from './containers.ts';
import { gitHub } from './gitHub.ts';
import { nodeOf } from './node.ts';
import { inOwnErrors } from './ownErrors.ts';
import { projectFolders } from './projectFolders.ts';
import { remoteGit } from './remoteGit.ts';
import { secretSearch } from './secretSearch.ts';
import { sessionFiles } from './sessionFiles.ts';
import { workspaces } from './workspaces.ts';

type AnsweredPorts = Omit<Executor, 'containers'> & {
  containers: Omit<ContainerPort, 'readLines'>;
  codeIn: (folder: string) => CodeRepository;
};

export class NodeExecutors {
  readonly #connections = new Map<string, Connection>();
  readonly #isRecovered: (nodeId: string) => boolean;

  constructor(isRecovered: (nodeId: string) => boolean) {
    this.#isRecovered = isRecovered;
  }

  connect(nodeId: string, connection: Connection): void {
    this.#connections.set(nodeId, connection);
  }

  of(nodeId: string): AnsweredPorts {
    return this.#ports(nodeId, () => this.#isRecovered(nodeId));
  }

  beforeRecovery(nodeId: string): AnsweredPorts {
    return this.#ports(nodeId, () => true);
  }

  #ports(nodeId: string, isOpen: () => boolean): AnsweredPorts {
    const askAlways: Ask = async (method, params, options) => {
      const connection = this.#connections.get(nodeId);
      if (connection === undefined) throw new NodeUnavailableError();
      try {
        return await connection.call(method, params, options);
      } catch (error) {
        throw inOwnErrors(error, method);
      }
    };
    const ask: Ask = async (method, params, options) => {
      if (!isOpen()) throw new NodeUnavailableError();
      return askAlways(method, params, options);
    };
    return {
      node: nodeOf(ask, askAlways),
      containers: containers(ask, askAlways),
      projects: projectFolders(askAlways),
      workspaces: workspaces(askAlways),
      files: sessionFiles(askAlways),
      secrets: secretSearch(askAlways),
      remoteGit: remoteGit(unlessStopped(askAlways)),
      github: gitHub(unlessStopped(askAlways)),
      codeIn: (folder) => codeRepository(askAlways, folder),
    };
  }
}
