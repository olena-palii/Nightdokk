import { NodeUnavailableError } from '../core/errors.ts';
import type { ContainerPort, Executor } from '../core/executor.ts';
import type { Ask } from './ask.ts';
import type { Connection } from './connection.ts';
import { readLines } from './logLines.ts';
import { inOwnErrors } from './ownErrors.ts';
import { projectFolders } from './projectFolders.ts';
import { sessionFiles } from './sessionFiles.ts';
import { workspaces } from './workspaces.ts';

type AnsweredPorts = Pick<Executor, 'projects' | 'workspaces' | 'files'> & { containers: Pick<ContainerPort, 'readLines'> };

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
      containers: { readLines: readLines(ask) },
    };
  }
}
