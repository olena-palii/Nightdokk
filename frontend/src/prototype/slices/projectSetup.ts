import { useMemo, useState } from 'react';
import { setupIn, startedLike, withSetup, type ProjectSetups } from '@/domain/projectSetup';
import { PROJECT_SETUPS, STANDARD_SETUP } from '@/mocks/projectSetups';
import type { ProjectSetupStore } from '@/store/projectSetup';

export function useMockProjectSetup(initialSetups: ProjectSetups = PROJECT_SETUPS): ProjectSetupStore {
  const [setups, setSetups] = useState(initialSetups);
  return useMemo(
    () => ({
      setupOf: (projectId) => setupIn(setups, projectId, STANDARD_SETUP),
      update: (projectId, patch) => setSetups((current) => withSetup(current, projectId, patch, STANDARD_SETUP)),
      startLike: (projectId, fromId) => setSetups((current) => startedLike(current, projectId, fromId, STANDARD_SETUP)),
    }),
    [setups],
  );
}
