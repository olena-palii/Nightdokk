import { egressPolicy } from '../core/egress.ts';
import { ExpectedError } from '../core/errors.ts';
import type { Executor, ProjectPlace } from '../core/executor.ts';
import type { ProviderPort } from '../core/providers.ts';
import { type Session, workspaceId } from '../core/session.ts';
import type { AgentOrder } from './agentStarts.ts';

export class UnsafeWorkspaceError extends ExpectedError {
  override readonly name = 'UnsafeWorkspaceError';
}

interface AgentPlace {
  readonly executor: Pick<Executor, 'node' | 'projects'>;
  readonly provider: ProviderPort;
  readonly project: ProjectPlace;
  readonly image: string;
}

export async function agentOrder(session: Session, command: readonly string[], place: AgentPlace): Promise<AgentOrder> {
  const { executor, provider, project, image } = place;
  const workspace = { kind: 'session', id: workspaceId(session) } as const;
  const remoteUrl = await executor.projects.remoteUrl(project);
  const problem = await executor.node.workspaceProblem(session.provider, workspace);
  if (problem !== null) throw new UnsafeWorkspaceError(problem);
  const { hosts } = egressPolicy(provider.apiHosts, remoteUrl, await executor.projects.manifestNames(project));
  return {
    owner: { kind: 'session', id: session.id },
    workspace,
    image,
    command,
    provider: session.provider,
    hosts: [...hosts].sort(),
    needs_graphics: session.needs_graphics,
  };
}
