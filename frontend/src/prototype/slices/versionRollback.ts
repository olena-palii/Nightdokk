import { INSTALLED_COMMITS } from '@/mocks/installedCommits';
import { useMemo, useState } from 'react';
import { mockRollback } from '@/mocks/versionRollback';
import type { VersionRollbackStore } from '@/store/versionRollback';

const OFFER = mockRollback({ kind: 'hidden', what: 'The names of connected devices are' }, INSTALLED_COMMITS);

export function useMockVersionRollback(): VersionRollbackStore {
  const [rolledBack, setRolledBack] = useState(false);
  return useMemo(() => ({ offer: OFFER, rolledBack, next: { kind: 'none' }, rollBack: () => setRolledBack(true) }), [rolledBack]);
}
