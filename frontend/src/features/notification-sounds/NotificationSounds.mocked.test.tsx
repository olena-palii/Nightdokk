import { fireEvent, render, screen } from '@testing-library/react';
import { StrictMode, useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { PrototypeStoreProvider } from '@/prototype/store';
import type { Run } from '@/domain/types';
import { StoreProviders } from '@/store/createSlice';
import { provideLimits, useLimitsStore } from '@/store/limits';
import { useProjectsStore } from '@/store/projects';
import { provideRuns, useRunsStore } from '@/store/runs';
import { useSoundsStore } from '@/store/sounds';
import { NotificationSounds } from './NotificationSounds';
import { playSound } from './playSound';

vi.mock('./playSound', () => ({ playSound: vi.fn(() => Promise.resolve(true)) }));

const RUNS = INITIAL_RUNS.filter((run) => !run.planning);

const played = () => vi.mocked(playSound).mock.calls.map(([event]) => event);

function SoundsWithChanges() {
  const runsStore = useRunsStore();
  const limitsStore = useLimitsStore();
  const [changes, setChanges] = useState<Record<string, Partial<Run>>>({});
  const [lowLimit, setLowLimit] = useState(false);
  const store = { ...useProjectsStore(), ...useSoundsStore(), ...runsStore };
  const runs = runsStore.runs.map((run) => ({ ...run, ...changes[run.id] }));
  const limits = limitsStore.limits.map((limit) =>
    lowLimit && limit.provider === 'claude' && limit.windows
      ? { ...limit, windows: limit.windows.map((window) => (window.kind === '5h' ? { ...window, remainingPct: 9 } : window)) }
      : limit,
  );
  const changeRunning = (count: number, change: (run: Run) => Partial<Run>) => {
    const running = runs.filter((run) => run.status.state === 'running');
    const visibleFirst = [
      ...running.filter((run) => store.isProjectVisible(run.projectId)),
      ...running.filter((run) => !store.isProjectVisible(run.projectId)),
    ];
    const targets = visibleFirst.slice(0, count);
    if (targets.length !== count) throw new Error('Not enough running runs');
    setChanges((previous) => ({ ...previous, ...Object.fromEntries(targets.map((run) => [run.id, change(run)])) }));
  };
  const ask = (count: number) => changeRunning(count, () => ({ status: { state: 'waiting_input', reason: 'question' } }));
  const finish = () =>
    changeRunning(1, (run) => ({
      status: { state: 'completed' },
      pr: {
        number: 230,
        title: run.title,
        state: 'open',
        checks: { passed: 9, failed: 0, pending: 0 },
        review: 'awaiting_you',
        conflict: false,
        unresolvedComments: 0,
        unavailableReason: null,
      },
    }));
  const waiting = store.runs.find((run) => run.status.state === 'waiting_input');
  const idleProject = store.projects.find(
    (project) => !store.runs.some((run) => run.projectId === project.id && run.status.state === 'running'),
  );
  const actions: Record<string, () => void> = {
    'Ask a question': () => ask(1),
    'Ask two questions': () => ask(2),
    'Finish a run': finish,
    'Lower the limit': () => setLowLimit(true),
    'Hide the running projects': () => {
      if (idleProject) store.selectOnlyProject(idleProject.id);
    },
    'Show all projects': store.selectAllProjects,
    'Tag a waiting run': () => {
      if (waiting) store.addRunTag(waiting.id, 'checked');
    },
    'Turn sounds off': () => store.setSoundSettings({ enabled: false, volume: 0.4 }),
    'Turn sounds on': () => store.setSoundSettings({ enabled: true, volume: 0.4 }),
  };
  return (
    <>
      <StoreProviders slices={[provideRuns({ ...runsStore, runs }), provideLimits({ ...limitsStore, limits })]}>
        <NotificationSounds />
      </StoreProviders>
      {Object.entries(actions).map(([name, onClick]) => (
        <button key={name} type="button" onClick={onClick}>
          {name}
        </button>
      ))}
    </>
  );
}

function click(...names: string[]) {
  for (const name of names) fireEvent.click(screen.getByRole('button', { name }));
}

describe('NotificationSounds', () => {
  beforeEach(() => {
    vi.mocked(playSound).mockClear();
    render(
      <StrictMode>
        <PrototypeStoreProvider initialRuns={RUNS}>
          <SoundsWithChanges />
        </PrototypeStoreProvider>
      </StrictMode>,
    );
  });

  it('is silent for what is already there on first render', () => expect(played()).toEqual([]));

  it('plays once for each new request', () => {
    click('Ask a question');
    expect(played()).toEqual(['request']);
    click('Ask a question');
    expect(played()).toEqual(['request', 'request']);
  });

  it('plays one sound when two requests arrive together', () => {
    click('Ask two questions');
    expect(played()).toEqual(['request']);
  });

  it('plays once when a run becomes ready', () => {
    click('Finish a run');
    expect(played()).toEqual(['ready']);
  });

  it('plays once when a limit crosses below 20%', () => {
    click('Lower the limit', 'Lower the limit');
    expect(played()).toEqual(['limit']);
  });

  it('does not replay when the project filter hides and shows a request', () => {
    click('Ask a question', 'Hide the running projects', 'Show all projects');
    expect(played()).toEqual(['request']);
  });

  it('stays silent for a hidden project, also once it is shown again', () => {
    click('Hide the running projects', 'Ask a question', 'Show all projects');
    expect(played()).toEqual([]);
  });

  it('is silent when a waiting run merely updates', () => {
    click('Tag a waiting run');
    expect(played()).toEqual([]);
  });

  it('is silent while sounds are off and does not catch up later', () => {
    click('Turn sounds off', 'Ask a question', 'Finish a run', 'Lower the limit', 'Turn sounds on');
    expect(played()).toEqual([]);
  });

  it('uses the volume from the settings', () => {
    click('Turn sounds on', 'Ask a question');
    expect(playSound).toHaveBeenCalledExactlyOnceWith('request', 0.4);
  });
});
