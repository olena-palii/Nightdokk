import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useApiRuns } from './useApiRuns';

let sent: string[];
let answer: () => Promise<Response>;

const started = () => Promise.resolve(new Response(JSON.stringify({ id: 'run', kind: 'workflow' }), { status: 201 }));
const broken = () => Promise.reject(new TypeError('Failed to fetch'));
const status = (code: number) => () => Promise.resolve(new Response('{}', { status: code }));

function open() {
  const { result, unmount } = renderHook(useApiRuns);
  const press = (task: string) => act(() => result.current.start(task, []).catch(() => 'failed'));
  return { press, unmount };
}

beforeEach(() => {
  sent = [];
  answer = started;
  window.localStorage.clear();
  vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => {
    if (init?.method !== 'POST') return new Promise<Response>(() => undefined);
    sent.push((JSON.parse(init.body as string) as { key: string }).key);
    return answer();
  });
});

afterEach(() => vi.unstubAllGlobals());

describe('the key of a run being started', () => {
  it.each([
    ['the connection broke', broken],
    ['a gateway gave up', status(504)],
  ])('is sent again when %s, also after a reload', async (_, failure) => {
    answer = failure;
    const first = open();
    await first.press('Fix the login');
    first.unmount();
    await open().press('Fix the login');

    expect(sent).toHaveLength(2);
    expect(sent[1]).toBe(sent[0]);
  });

  it.each([
    ['the run started', started, 'Fix the login'],
    ['Nightdokk refused it', status(503), 'Fix the login'],
    ['the task was changed', broken, 'Fix the logout'],
  ])('is a new one after %s', async (_, first, next) => {
    answer = first;
    const { press } = open();
    await press('Fix the login');
    await press(next);

    expect(sent[1]).not.toBe(sent[0]);
  });
});
