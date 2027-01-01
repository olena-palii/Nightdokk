import { INSTALLED_COMMITS } from '@/mocks/installedCommits';
import { useMemo, useState } from 'react';
import type { UpdatesStore } from '@/store/updates';

const VERSION: UpdatesStore['version'] = {
  status: 'ready',
  value: {
    state: 'behind',
    commit: '991d0204c1f5b7a2e8d3964f0b7c5e1a2d8f6390',
    short_commit: '991d020',
    has_local_changes: false,
    ahead: 0,
    behind: 3,
    brings: ['page', 'code', 'migration', 'packages', 'image', 'start_scripts'],
    keeps_running: false,
    missing: [
      {
        commit: 'c41e7a95d20b6f38e1a7c9045bd2f8630e9a7b14',
        short_commit: 'c41e7a9',
        title: 'fix(git): leave out worktrees whose folder is missing (#92)',
      },
      {
        commit: '7b0f2d6e8a3c5914f6e0b2d7a9c81435e2f7d096',
        short_commit: '7b0f2d6',
        title: 'feat(statistics): group the Statistics tabs by question (#87)',
      },
      {
        commit: '5d37bf2a6c9e10843bd7f5e2c0a9164837fe5b2d',
        short_commit: '5d37bf2',
        title: 'fix(frontend): remove the side shadows from scroll areas (#86)',
      },
    ],
    checked_at: new Date(Date.now() - 12 * 60_000).toISOString(),
  },
};

function withoutLastUpdate(version: UpdatesStore['version']): UpdatesStore['version'] {
  if (version.status !== 'ready') return version;
  const { value } = version;
  const missing = [...value.missing, ...INSTALLED_COMMITS];
  const before = { commit: '4b1f0a7c9d2e6f8a1b3c5d7e9f0a2b4c6d8e0f1a', short_commit: '4b1f0a7' };
  return { ...version, value: { ...value, ...before, behind: missing.length, missing } };
}

export function useMockUpdates(rolledBack: boolean): UpdatesStore {
  const [checked, setVersion] = useState(VERSION);
  const version = useMemo(() => (rolledBack ? withoutLastUpdate(checked) : checked), [checked, rolledBack]);
  return useMemo(
    () => ({
      version,
      lastVersion: version.status === 'ready' ? version.value : null,
      checkNow: () => {
        setVersion((last) =>
          last.status === 'ready' ? { ...last, value: { ...last.value, checked_at: new Date().toISOString() } } : last,
        );
        return Promise.resolve();
      },
    }),
    [version],
  );
}
