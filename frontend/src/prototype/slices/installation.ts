import { useMemo, useState } from 'react';
import type { Installation } from '@/domain/installation';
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
    commits: [
      'feat(updates): check for a new version at once (#90)',
      'fix(remote-access): show that Connect is in progress (#89)',
      'feat(navigation): return to the same page with Back (#88)',
      'fix(ui): keep the focus inside an open dialog (#85)',
      'feat(ui): choose the kind of session with buttons (#84)',
      'fix(board): keep the place of the board after a reload (#83)',
    ].map((title, index) => ({ commit: `installed-${String(index)}`, short_commit: 'installed', title })),
  },
};

export function useMockInstallation() {
  const [value, setValue] = useState(NOT_STARTED);
  const store = useMemo<InstallationStore>(
    () => ({
      installation: { status: 'ready', value },
      lastRead: value,
      starting: false,
      startProblem: null,
      startUpdate: () => {
        setValue({ ...NOT_STARTED, phase: 'preparing', step: 'installing the dependencies' });
      },
    }),
    [value],
  );
  return { store };
}
