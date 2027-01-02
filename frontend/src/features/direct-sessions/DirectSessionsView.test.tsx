import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { api } from '@/api/client';

type Sessions = Awaited<ReturnType<typeof api.allSessions>>;
type Session = Sessions[number];
type Runs = Awaited<ReturnType<typeof api.sessionRuns>>;

const session = (id: string, title: string, fields: object = {}) =>
  ({
    id,
    title,
    agent: 'coder',
    branch_name: `nightdokk/${id}`,
    state: 'completed',
    error_message: null,
    cancelling: false,
    archiving: false,
    paused_limit: null,
    recovery: { problem: null },
    orchestrator: null,
    started_at: '2026-12-05T10:00:00Z',
    finished_at: null,
    updated_at: '2026-12-05T10:00:00Z',
    archived_at: null,
    ...fields,
  }) as unknown as Session;

const asking = session('aaaaaaaa-1', 'Rename the folder', { state: 'waiting_input' });
const working = session('bbbbbbbb-2', 'Speed up the map', { state: 'running' });
const step = session('cccccccc-3', 'Fix it: implement', { orchestrator: { run_id: 'dddddddd-4', step_id: 'implement' } });
const old = session('eeeeeeee-5', 'Old talk', { archived_at: '2026-12-04T10:00:00Z' });

class Stream extends EventTarget {
  static open: Stream[] = [];
  constructor(readonly url: string) {
    super();
    Stream.open.push(this);
  }
  close() {
    Stream.open = Stream.open.filter((stream) => stream !== this);
  }
  send(id: number, sessionId: string, kind: string, payload: object) {
    const data = JSON.stringify({
      id,
      session_id: sessionId,
      kind,
      payload_json: JSON.stringify(payload),
      created_at: '2026-12-05T11:00:00Z',
    });
    this.dispatchEvent(new MessageEvent('message', { data }));
  }
}

let sessions: Sessions;
let question: object | null;
const settle = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-05T12:00:00Z') });
  vi.stubGlobal('fetch', () => new Promise(() => undefined));
  vi.stubGlobal('EventSource', Stream);
  Stream.open = [];
  sessions = [asking, working, step, old];
  question = { session_id: asking.id, id: 2, prompt: 'Which folder?' };
  vi.spyOn(api, 'runs').mockResolvedValue([]);
  vi.spyOn(api, 'allSessions').mockImplementation(() => Promise.resolve(sessions));
  vi.spyOn(api, 'sessionRuns').mockImplementation(() =>
    Promise.resolve([
      { kind: 'session', id: asking.id, question, tags: ['docs'], usage: { input_tokens: 1, output_tokens: 1 } },
    ] as unknown as Runs),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.innerWidth = 1440;
});

async function open(hash: string) {
  window.location.hash = hash;
  render(<App />);
  await settle();
}
const press = async (name: string | RegExp) => {
  fireEvent.click(screen.getByRole('button', { name }));
  await settle();
};
const change = (id: string, fields: object) => {
  sessions = sessions.map((item) => (item.id === id ? { ...item, ...fields } : item));
};
const titles = () => screen.queryAllByRole('row').flatMap((row) => row.querySelector('.run-row-title')?.textContent ?? []);

describe('the Sessions page', () => {
  it('lists the sessions you talk to, and those of runs under their own button', async () => {
    await open('#/sessions/active');
    expect(titles()).toEqual(['Rename the folder', 'Speed up the map']);
    await press('Run');
    expect(titles()).toEqual(['Fix it: implement']);
    await press('Internal');
    fireEvent.click(screen.getByRole('tab', { name: /Archived/ }));
    await settle();
    expect(titles()).toEqual(['Old talk']);
    expect(screen.getByRole('rowheader')).toHaveTextContent('Yesterday 4 Dec');
  });

  it('shows the conversation, and answers the open question', async () => {
    const reply = vi.spyOn(api, 'reply').mockImplementation(() => {
      change(asking.id, { state: 'running' });
      question = null;
      return Promise.resolve(asking);
    });
    await open(`#/sessions/active/${asking.id}/chat`);
    act(() => {
      Stream.open[0]?.send(1, asking.id, 'tool_call', { name: 'Bash' });
      Stream.open[0]?.send(2, asking.id, 'input_requested', { prompt: 'Which folder?' });
    });
    await settle(100);
    const chat = within(screen.getByRole('log'));
    expect(chat.getByRole('group', { name: 'Used Bash' })).toBeInTheDocument();
    expect(chat.getAllByText('Which folder?')).toHaveLength(1);
    fireEvent.change(screen.getByRole('textbox', { name: 'Reply to Rename the folder' }), { target: { value: 'The new one' } });
    await press('Reply');
    expect(reply).toHaveBeenCalledExactlyOnceWith(asking.id, 2, 'The new one', []);
    expect(screen.queryByRole('textbox', { name: /Reply to/ })).not.toBeInTheDocument();
    expect(chat.getByText('Which folder?')).toBeInTheDocument();
  });

  it('names the asker the session agent', async () => {
    await open(`#/sessions/active/${asking.id}/chat`);
    expect(screen.getByRole('log')).toHaveTextContent('Session agentNeeds your answer');
  });

  it('still says why an answer was refused when its question is gone', async () => {
    vi.spyOn(api, 'reply').mockImplementation(() => {
      question = null;
      return Promise.reject(new Error('This question is closed'));
    });
    await open(`#/sessions/active/${asking.id}/chat`);
    fireEvent.change(screen.getByRole('textbox', { name: /Reply to/ }), { target: { value: 'The new one' } });
    await press('Reply');
    expect(screen.getByRole('log')).toHaveTextContent('The answer was not sent: This question is closed');
  });

  it('sends you to the run to answer the agent of a run, and cannot archive it', async () => {
    await open(`#/sessions/active/${step.id}/chat`);
    expect(screen.getByRole('button', { name: 'Run' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(/You answer and approve in its run/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'dddddddd' })).toHaveAttribute('href', '#/run/dddddddd-4');
    expect(screen.queryByRole('button', { name: 'Archive' })).not.toBeInTheDocument();
  });

  it('holds a live connection only for the session on the screen', async () => {
    await open(`#/sessions/active/${working.id}/chat`);
    expect(Stream.open.map(({ url }) => url)).toEqual([`/api/sessions/${working.id}/events/stream`]);
    await press('Rename the folder');
    expect(Stream.open.map(({ url }) => url)).toEqual([`/api/sessions/${asking.id}/events/stream`]);
    const reads = vi.mocked(api.allSessions).mock.calls.length;
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Pages' })).getByRole('button', { name: /Runs/ }));
    await settle(30_000);
    expect(Stream.open).toEqual([]);
    expect(api.allSessions).toHaveBeenCalledTimes(reads);
  });

  it('opens on its own page in a small window', async () => {
    window.innerWidth = 390;
    await open('#/sessions/active');
    await press('Speed up the map');
    expect(window.location.hash).toBe(`#/session/${working.id}/chat`);
    expect(screen.getByRole('heading', { level: 1, name: 'Speed up the map' })).toBeInTheDocument();
  });
});

describe('the archive of a session', () => {
  const sentences = () =>
    within(screen.getByRole('dialog'))
      .getAllByRole('paragraph')
      .map(({ textContent }) => textContent);

  it('warns only of what is true, and stays closed for good', async () => {
    vi.spyOn(api, 'previewArchive').mockResolvedValue({ stops_agent: true, uncommitted_changes: false });
    const archive = vi.spyOn(api, 'archive').mockImplementation(() => {
      change(working.id, { archiving: true });
      return Promise.resolve(working);
    });
    await open(`#/sessions/active/${working.id}/chat`);
    await press('Archive');
    expect(sentences()).toEqual(['You can’t undo this.', 'The agent is working and will be stopped.']);
    await press('Archive session');
    expect(archive).toHaveBeenCalledExactlyOnceWith(working.id);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByText('Being archived · Read-only conversation')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Archive' })).not.toBeInTheDocument();
    change(working.id, { archiving: false, state: 'cancelled', archived_at: '2026-12-05T12:00:05Z' });
    await settle(5_000);
    expect(screen.getByText('Archived · Read-only conversation')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Archived/ })).toHaveTextContent('2');
  });

  it.each([
    ['could not read the changes', () => Promise.resolve({ stops_agent: false, uncommitted_changes: null })],
    ['did not answer', () => Promise.reject(new Error('offline'))],
  ])('says that changes may be lost when the check %s', async (_case, preview) => {
    vi.spyOn(api, 'previewArchive').mockImplementation(preview);
    await open(`#/sessions/active/${working.id}/chat`);
    await press('Archive');
    expect(sentences()[1]).toMatch(/could not check for changes that are not committed/);
  });

  it('lets you keep the session while the changes are checked, but not while the archive is sent', async () => {
    const keep = () => screen.getByRole('button', { name: 'Keep session' });
    let checked: (warnings: Awaited<ReturnType<typeof api.previewArchive>>) => void = () => undefined;
    vi.spyOn(api, 'previewArchive').mockReturnValue(new Promise((done) => (checked = done)));
    vi.spyOn(api, 'archive').mockReturnValue(new Promise(() => undefined));
    await open(`#/sessions/active/${working.id}/chat`);
    await press('Archive');
    expect(keep()).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Archive session' })).toBeDisabled();
    checked({ stops_agent: false, uncommitted_changes: false });
    await settle(0);
    await press('Archive session');
    expect(keep()).toBeDisabled();
  });

  it('keeps the dialog open and says why when archiving fails', async () => {
    vi.spyOn(api, 'previewArchive').mockResolvedValue({ stops_agent: false, uncommitted_changes: true });
    vi.spyOn(api, 'archive').mockRejectedValue(new Error('offline'));
    await open(`#/sessions/active/${working.id}/chat`);
    await press('Archive');
    expect(sentences()[1]).toBe('Changes that are not committed will be deleted.');
    await press('Archive session');
    expect(screen.getByRole('alert')).toHaveTextContent('Nightdokk did not confirm the archive: offline');
  });

  it('says that Podman does not respond, which only the list of runs knows', async () => {
    const reason = { kind: 'node_unavailable' };
    const listed = (state: string) =>
      [{ kind: 'session', id: working.id, state, reason, question: null, tags: [], usage: null }] as unknown as Runs;
    vi.mocked(api.sessionRuns).mockResolvedValue(listed('running'));
    await open(`#/session/${working.id}`);
    expect(screen.getByText('Podman is not responding')).toBeInTheDocument();
    change(working.id, { state: 'completed' });
    await settle(5_000);
    expect(screen.queryByText('Podman is not responding')).not.toBeInTheDocument();
  });
});
