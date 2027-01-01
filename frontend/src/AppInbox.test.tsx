import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';

interface Saved {
  id: string;
  text: string;
  created_at: string;
}

let kept: Saved[];
let refuse: string | null;
let answer: () => void;

const reply = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));

function inboxReply(url: string, init?: RequestInit) {
  if (init?.method === 'POST') {
    if (refuse !== null) return reply({ detail: refuse }, 503);
    const { text } = JSON.parse(init.body as string) as { text: string };
    const saved = { id: `id-${String(kept.length)}`, text, created_at: new Date().toISOString() };
    kept = [saved, ...kept];
    return reply(saved, 201);
  }
  if (init?.method === 'DELETE') {
    const gone = kept.find(({ id }) => url.endsWith(id));
    kept = kept.filter((item) => item !== gone);
    return reply(gone);
  }
  return reply(kept);
}

const field = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Capture to inbox' });
const save = () => screen.getByRole('button', { name: 'Save to inbox' });
const write = (text: string) => fireEvent.change(field(), { target: { value: text } });
const inbox = () => screen.getByRole('region', { name: 'Inbox' });
const openInbox = () => fireEvent.click(within(screen.getByRole('navigation', { name: 'Pages' })).getByRole('button', { name: 'Inbox' }));

beforeEach(() => {
  kept = [];
  refuse = null;
  window.localStorage.clear();
  window.location.hash = '#/agents';
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
    url.startsWith('/api/inbox') ? inboxReply(url, init) : new Promise<Response>(() => undefined),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the product inbox', () => {
  it('saves a thought written on another page, lists it, keeps it after a reload and dismisses it', async () => {
    render(<App />);
    write('Try a cheaper reviewer');
    fireEvent.click(save());
    await screen.findByText('Saved to inbox');
    expect(field().value).toBe('');
    openInbox();
    await screen.findByRole('region', { name: 'Inbox' });
    expect(await within(inbox()).findByText('Try a cheaper reviewer')).toBeVisible();

    cleanup();
    render(<App />);
    expect(await within(inbox()).findByText('Try a cheaper reviewer')).toBeVisible();
    expect(within(inbox()).getByText('To myself')).toBeVisible();
    expect(within(inbox()).queryByRole('button', { name: 'Task' })).not.toBeInTheDocument();

    fireEvent.click(within(inbox()).getByRole('button', { name: 'Dismiss' }));
    expect(await within(inbox()).findByText('Inbox is clear.')).toBeVisible();
    expect(kept).toEqual([]);
  });

  it('keeps a thought that was not saved over a reload, and forgets it once it is saved', async () => {
    refuse = 'The database is busy';
    render(<App />);
    write('Survive the crash');
    fireEvent.click(save());
    await screen.findByRole('alert');

    cleanup();
    render(<App />);
    expect(field().value).toBe('Survive the crash');

    refuse = null;
    fireEvent.click(save());
    await screen.findByText('Saved to inbox');
    cleanup();
    render(<App />);
    expect(field().value).toBe('');
  });

  it('keeps the text in the field and says why it was not saved', async () => {
    refuse = 'The database is busy';
    render(<App />);
    write('Do not lose me');
    fireEvent.click(save());

    expect(await screen.findByRole('alert')).toHaveTextContent('Not saved: The database is busy');
    expect(field().value).toBe('Do not lose me');

    refuse = null;
    fireEvent.click(save());
    await screen.findByText('Saved to inbox');
    expect(field().value).toBe('');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(kept.map(({ text }) => text)).toEqual(['Do not lose me']);
  });

  it('holds the field while a thought is being saved, and sends it once', async () => {
    const posts = vi.fn();
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      if (init?.method !== 'POST') return url === '/api/inbox' ? reply(kept) : new Promise<Response>(() => undefined);
      posts();
      return new Promise<Response>((resolve) => {
        answer = () => {
          const saved = { id: 'a', text: 'first', created_at: new Date().toISOString() };
          kept = [saved];
          resolve(new Response(JSON.stringify(saved)));
        };
      });
    });
    render(<App />);
    write('first');
    fireEvent.click(save());
    expect(field()).toHaveAttribute('readonly');
    fireEvent.submit(field());
    await act(async () => {
      answer();
      await Promise.resolve();
    });

    openInbox();
    expect(await screen.findByText('first')).toBeVisible();
    expect(field()).not.toHaveAttribute('readonly');
    expect(field().value).toBe('');
    expect(posts).toHaveBeenCalledTimes(1);
  });

  it('reads the list again and again only while the Inbox is open', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const reads = vi.fn();
    vi.stubGlobal('fetch', (url: string) => {
      if (url !== '/api/inbox') return new Promise<Response>(() => undefined);
      reads();
      return reply(kept);
    });
    render(<App />);
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(reads).toHaveBeenCalledTimes(1);

    openInbox();
    await screen.findByText('Inbox is clear.');
    kept = [{ id: 'phone', text: 'From the phone', created_at: new Date().toISOString() }];
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(screen.getByText('From the phone')).toBeVisible();
    vi.useRealTimers();
  });

  it('does not bring back a thought that was dismissed before its save was answered', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let listIsSlow = false;
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      const unanswered = !url.startsWith('/api/inbox') || (listIsSlow && init?.method === undefined);
      if (unanswered) return new Promise<Response>(() => undefined);
      if (init?.method !== 'POST') return inboxReply(url, init);
      const saved = inboxReply(url, init);
      return new Promise<Response>((resolve) => {
        answer = () => resolve(saved);
      });
    });
    window.location.hash = '#/inbox';
    render(<App />);
    await screen.findByText('Inbox is clear.');
    write('Quickly gone');
    fireEvent.click(save());
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    await screen.findByText('Inbox is clear.');

    listIsSlow = true;
    await act(async () => {
      answer();
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText('Saved to inbox')).toBeInTheDocument();
    expect(screen.queryByText('Quickly gone')).not.toBeInTheDocument();
    vi.useRealTimers();
  });
});
