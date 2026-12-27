import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Installation, RunningVersion } from '@/domain/updates';
import type { UpdatesStore } from '@/store/updates';

const NEWEST = 'c41e7a9';

const IDLE: Installation = {
  phase: 'none',
  step: null,
  short_commit: null,
  problem: null,
  finished_at: null,
  start_again: false,
  build_image: false,
  blocked: null,
};

const STEPS: readonly Installation[] = [
  ...['looking for the newest version', 'downloading', 'installing the dependencies', 'building the site', 'checking the new version'].map(
    (step): Installation => ({ ...IDLE, phase: 'preparing', step }),
  ),
  { ...IDLE, phase: 'switching', short_commit: NEWEST },
];

const STEP_MS = 600;

const BEHIND: RunningVersion = {
  state: 'behind',
  commit: '991d0204c1f5b7a2e8d3964f0b7c5e1a2d8f6390',
  short_commit: '991d020',
  has_local_changes: false,
  ahead: 0,
  behind: 3,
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
  installation: IDLE,
};

const updated = (): RunningVersion => ({
  ...BEHIND,
  state: 'up_to_date',
  commit: BEHIND.missing[0]?.commit ?? null,
  short_commit: NEWEST,
  behind: 0,
  missing: [],
  installation: {
    ...IDLE,
    phase: 'done',
    short_commit: NEWEST,
    finished_at: new Date().toISOString(),
    start_again: true,
    build_image: true,
  },
});

export function useMockUpdates() {
  const [step, setStep] = useState<number | null>(null);
  const [value, setValue] = useState(BEHIND);

  useEffect(() => {
    if (step === null) return;
    const timer = window.setTimeout(() => {
      if (step + 1 < STEPS.length) {
        setStep(step + 1);
        return;
      }
      setStep(null);
      setValue(updated());
    }, STEP_MS);
    return () => window.clearTimeout(timer);
  }, [step]);

  const install = useCallback(() => {
    setStep(0);
    return Promise.resolve();
  }, []);

  const store = useMemo<UpdatesStore>(() => {
    const installation = step === null ? value.installation : (STEPS[step] ?? IDLE);
    return { version: { status: 'ready', value: { ...value, installation } }, silentSince: null, install };
  }, [step, value, install]);
  return { store };
}
