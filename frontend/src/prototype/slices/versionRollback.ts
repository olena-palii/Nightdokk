import { INSTALLED_COMMITS } from '@/mocks/installedCommits';
import { useMemo, useState } from 'react';
import { mockRollback } from '@/mocks/versionRollback';
import type { VersionRollbackStore } from '@/store/versionRollback';

const NEXT = { kind: 'step', step: 'After the rollback, stop Nightdokk and run npm start.' } as const;

const OFFER = mockRollback({ kind: 'hidden', what: 'The names of connected devices are' }, INSTALLED_COMMITS);

export function useMockVersionRollback(): VersionRollbackStore {
  const [rolledBack, setRolledBack] = useState(false);
  return useMemo(() => ({ offer: OFFER, rolledBack, next: NEXT, rollBack: () => setRolledBack(true) }), [rolledBack]);
}
