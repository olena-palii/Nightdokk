import type { Rollback } from '@/domain/rollback';
import { repairedSince } from '@/domain/versionRollback';
import { INSTALLED_COMMITS } from '@/mocks/installedCommits';
import { useMemo, useState } from 'react';
import { mockRollback } from '@/mocks/versionRollback';
import type { VersionRollbackStore } from '@/store/versionRollback';

const NEXT = { kind: 'step', step: 'After the rollback, stop Nightdokk and run npm start.' } as const;

const OFFER = mockRollback({ kind: 'hidden', what: 'The names of connected devices are' }, INSTALLED_COMMITS);

export function useMockVersionRollback(rollbacks: readonly Rollback[]): VersionRollbackStore {
  const [rolledBackAt, setRolledBackAt] = useState<number | null>(null);
  const count = rollbacks.length;
  const rolledBack = rolledBackAt !== null;
  const repaired = rolledBackAt !== null && repairedSince(rolledBackAt, rollbacks);
  return useMemo(
    () => ({ offer: OFFER, rolledBack, repaired, next: NEXT, rollBack: () => setRolledBackAt(count) }),
    [rolledBack, repaired, count],
  );
}
