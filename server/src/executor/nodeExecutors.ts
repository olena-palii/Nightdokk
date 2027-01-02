import { NodeUnavailableError } from '../core/errors.ts';
import type { Executor } from '../core/executor.ts';
import { type Ask, unlessStopped } from './ask.ts';
import type { Connection } from './connection.ts';
import { gitHub } from './gitHub.ts';
import { inOwnErrors } from './ownErrors.ts';
import { projectFolders } from './projectFolders.ts';
import { remoteGit } from './remoteGit.ts';
import { secretSearch } from './secretSearch.ts';
import { sessionFiles } from './sessionFiles.ts';
import { workspaces } from './workspaces.ts';

type AnsweredPorts = Pick<Executor, 'projects' | 'workspaces' | 'files' | 'secrets' | 'remoteGit' | 'github'>;

export class NodeExecutors {
  readonly #connections = new Map<string, Connection>();

  connect(nodeId: string, connection: Connection): void {
    this.#connections.set(nodeId, connection);
  }

  of(nodeId: string): AnsweredPorts {
    const ask: Ask = async (method, params, options) => {
      const connection = this.#connections.get(nodeId);
      if (connection === undefined) throw new NodeUnavailableError();
      try {
        return await connection.call(method, params, options);
      } catch (error) {
        throw inOwnErrors(error, method);
      }
    };
    return {
      projects: projectFolders(ask),
      workspaces: workspaces(ask),
      files: sessionFiles(ask),
      secrets: secretSearch(ask),
      remoteGit: remoteGit(unlessStopped(ask)),
      github: gitHub(unlessStopped(ask)),
    };
  }
}
