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
};

export function useMockInstallation() {
  const [value, setValue] = useState(NOT_STARTED);
  const store = useMemo<InstallationStore>(
    () => ({
      installation: { status: 'ready', value },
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
