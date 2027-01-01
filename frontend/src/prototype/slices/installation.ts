import { useMemo, useState } from 'react';
import type { Installation } from '@/domain/installation';
import { INSTALLED_COMMITS } from '@/mocks/installedCommits';
import { VERSION_BEFORE_INSTALLED_AT } from '@/mocks/versionRollback';
import type { InstallationStore } from '@/store/installation';

const NOT_STARTED: Installation = {
  phase: 'none',
  step: null,
  short_commit: null,
  problem: null,
  blocked: null,
  running_commit: null,
  start_again: false,
  run: null,
  image_command: null,
  never_updated: false,
  last_update: {
    finished_at: new Date(Date.now() - 2 * 24 * 60 * 60_000).toISOString(),
    count: 6,
    commits: INSTALLED_COMMITS,
  },
};

const ROLLED_BACK: Installation = { ...NOT_STARTED, last_update: { finished_at: VERSION_BEFORE_INSTALLED_AT, count: 0, commits: [] } };

export function useMockInstallation(rolledBack: boolean) {
  const [progress, setProgress] = useState<Pick<Installation, 'phase' | 'step'>>({ phase: 'none', step: null });
  const value = useMemo(() => ({ ...(rolledBack ? ROLLED_BACK : NOT_STARTED), ...progress }), [rolledBack, progress]);
  const store = useMemo<InstallationStore>(
    () => ({
      installation: { status: 'ready', value },
      lastRead: value,
      starting: false,
      startProblem: null,
      startUpdate: () => {
        setProgress({ phase: 'preparing', step: 'installing the dependencies' });
      },
    }),
    [value],
  );
  return { store };
}
