import { expect, it } from 'vitest';
import type { Executor, Place, ProjectPlace } from '../core/executor.ts';
import type { ProviderPort } from '../core/providers.ts';
import { aSession, ID, idOf } from '../test/samples.ts';
import { agentOrder, UnsafeWorkspaceError } from './launching.ts';

const PROJECT = { id: ID, folder: 'copy' } as const;
const RUN = idOf(7);
const session = aSession({ orchestrator: { run_id: RUN, step_id: 'code' }, branch_name: `nightdokk/${RUN}`, needs_graphics: true });
const provider = { apiHosts: new Set(['api.provider.test']) } as Partial<ProviderPort> as ProviderPort;

function place(problem: string | null) {
  const asked: (ProjectPlace | Place | string)[] = [];
  const answer = <T>(of: ProjectPlace | Place | string, value: T): Promise<T> => {
    asked.push(of);
    return Promise.resolve(value);
  };
  const projects: Partial<Executor['projects']> = {
    remoteUrl: (project) => answer(project, 'git@github.com:owner/repo.git'),
    manifestNames: (project) => answer(project, ['Cargo.toml']),
  };
  const node: Partial<Executor['node']> = { workspaceProblem: (_, workspace) => answer(workspace, problem) };
  const executor = { projects, node } as Pick<Executor, 'node' | 'projects'>;
  return { asked, place: { executor, provider, project: PROJECT, image: 'agent' } };
}

it('an agent works in the workspace of its run and reaches only the hosts it needs', async () => {
  const { asked, place: at } = place(null);
  const workspace = { kind: 'session', id: RUN };
  expect(await agentOrder(session, ['work', 'on it'], at)).toEqual({
    owner: { kind: 'session', id: ID },
    workspace,
    image: 'agent',
    command: ['work', 'on it'],
    provider: 'codex',
    hosts: ['api.provider.test', 'crates.io', 'github.com', 'index.crates.io', 'static.crates.io'],
    needs_graphics: true,
  });
  expect(asked).toEqual([PROJECT, workspace, PROJECT]);
});

it('a workspace with files that could change the agent is refused with its problem', async () => {
  const { place: at } = place('a link named .codex');
  await expect(agentOrder(session, ['work'], at)).rejects.toThrow(new UnsafeWorkspaceError('a link named .codex'));
});
