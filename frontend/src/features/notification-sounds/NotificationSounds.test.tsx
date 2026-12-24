import { fireEvent, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import { useDemoControls } from '@/store/demo';
import { useProjectsStore } from '@/store/projects';
import { useRunsStore } from '@/store/runs';
import { useSoundsStore } from '@/store/sounds';
import { NotificationSounds } from './NotificationSounds';
import { playSound } from './playSound';

vi.mock('./playSound', () => ({ playSound: vi.fn(() => Promise.resolve(true)) }));

const played = () => vi.mocked(playSound).mock.calls.map(([event]) => event);

function Controls() {
  const demo = useDemoControls();
  if (!demo) throw new Error('The demo controls are not provided');
  const store = { ...demo, ...useProjectsStore(), ...useRunsStore(), ...useSoundsStore() };
  const waiting = store.runs.find((run) => run.status.state === 'waiting_input');
  const idleProject = store.projects.find(
    (project) => !store.runs.some((run) => run.projectId === project.id && run.status.state === 'running'),
  );
  const actions: Record<string, () => void> = {
    'Ask a question': () => store.simulateEvent('request'),
    'Ask two questions': () => {
      store.simulateEvent('request');
      store.simulateEvent('request');
    },
    'Finish a run': () => store.simulateEvent('ready'),
    'Lower the limit': () => store.simulateEvent('limit'),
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
  return Object.entries(actions).map(([name, onClick]) => (
    <button key={name} type="button" onClick={onClick}>
      {name}
    </button>
  ));
}

function click(...names: string[]) {
  for (const name of names) fireEvent.click(screen.getByRole('button', { name }));
}

describe('NotificationSounds', () => {
  beforeEach(() => {
    vi.mocked(playSound).mockClear();
    render(
      <StrictMode>
        <PrototypeStoreProvider>
          <NotificationSounds />
          <Controls />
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
