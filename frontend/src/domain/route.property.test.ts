import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { formatRoute, parseRoute, type PrototypeRoute, managerTabs } from './route';

const id = fc.string({ minLength: 1, unit: 'grapheme' });

const routes: fc.Arbitrary<PrototypeRoute> = fc.oneof(
  fc.constant<PrototypeRoute>({ page: 'settings' }),
  fc.constant<PrototypeRoute>({ page: 'settings', section: 'remote-access' }),
  fc.constant<PrototypeRoute>({ page: 'projects' }),
  fc
    .tuple(id, fc.option(id.filter((name) => name !== 'main')), fc.option(fc.constantFrom('README.md', 'docs/a b.md', 'docs/deep/c.md')))
    .map(([projectId, branch, path]): PrototypeRoute => ({ page: 'docs', projectId, branch, path })),
  fc.tuple(id, fc.constantFrom(...managerTabs)).map(([managerId, tab]): PrototypeRoute => ({ page: 'managers', managerId, tab })),
  fc.tuple(id, fc.constantFrom(...managerTabs)).map(([managerId, tab]): PrototypeRoute => ({ page: 'manager', managerId, tab })),
  id.map((proofId): PrototypeRoute => ({ page: 'managers', managerId: 'm', tab: 'proof', proofId })),
  id.map((runId): PrototypeRoute => ({ page: 'run', runId, tab: null })),
  id.map((boardId): PrototypeRoute => ({ page: 'boards', boardId, taskId: undefined })),
  id.map((profile): PrototypeRoute => ({ page: 'stages', stageKey: null, profile })),
  id.map((projectId): PrototypeRoute => ({ page: 'project-setup', projectId })),
  id.map((taskId): PrototypeRoute => ({ page: 'task', taskId })),
  id.map((noteId): PrototypeRoute => ({ page: 'notes', noteId })),
  id.map((designId): PrototypeRoute => ({ page: 'designs', designId })),
  fc
    .record({ version: fc.integer({ min: 1, max: 999 }), lines: fc.array(fc.integer({ min: 1, max: 999 }), { minLength: 1 }) })
    .map((place): PrototypeRoute => ({ page: 'designs', designId: 'design-1', place })),
  id.map((experimentId): PrototypeRoute => ({ page: 'experiments', experimentId })),
  fc.constant<PrototypeRoute>({ page: 'history', tab: 'rollbacks' }),
  id.map((at): PrototypeRoute => ({ page: 'history', at })),
);

describe('routes', () => {
  it('reads back every address it writes, whatever the ids contain', () => {
    fc.assert(
      fc.property(routes, (route) => {
        expect(parseRoute(formatRoute(route))).toEqual(route);
      }),
    );
  });

  it('reads any address without failing, even one that is badly encoded', () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.string(),
          fc.string().map((text) => `#/%${text}`),
        ),
        (hash) => Boolean(parseRoute(hash).page),
      ),
    );
  });
});
