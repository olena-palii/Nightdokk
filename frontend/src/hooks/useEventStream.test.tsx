import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api/client';
import { useEventStream } from './useEventStream';

class Source extends EventTarget {
  closed = false;
  close() {
    this.closed = true;
  }
  say(type: string, data = '{}') {
    act(() => {
      this.dispatchEvent(new MessageEvent(type, { data }));
    });
  }
}

const frame = (id: number, state: string) =>
  JSON.stringify({
    id,
    session_id: 's1',
    kind: 'state_changed',
    payload_json: JSON.stringify({ state }),
    created_at: '2026-01-01T00:00:00Z',
  });

const seconds = (count: number) => act(() => vi.advanceTimersByTimeAsync(count * 1_000));
let sources: Source[] = [];
const latest = () => sources.at(-1) as Source;

beforeEach(() => {
  sources = [];
  vi.useFakeTimers();
  vi.spyOn(api, 'eventStream').mockImplementation(() => {
    const source = new Source();
    sources.push(source);
    return source as unknown as EventSource;
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('a live stream that goes silent', () => {
  it('is kept while it gives signs of life, and opened again after 45 seconds without one', async () => {
    renderHook(() => useEventStream('s1'));
    latest().say('open');
    await seconds(30);
    latest().say('alive');
    await seconds(44);
    latest().say('message', frame(1, 'running'));
    await seconds(44);
    expect(sources).toHaveLength(1);

    await seconds(1);

    expect(sources).toHaveLength(2);
    expect(sources[0]?.closed).toBe(true);
  });

  it('reads the events again without showing one twice, also when the new connection never opens', async () => {
    const { result } = renderHook(() => useEventStream('s1'));
    latest().say('open');
    latest().say('message', frame(1, 'running'));
    await seconds(90);
    expect(sources).toHaveLength(3);

    latest().say('message', frame(1, 'running'));
    latest().say('message', frame(2, 'running'));
    await seconds(1);

    expect(result.current.events.map((event) => event.id)).toEqual([1, 2]);
  });

  it('is opened again when the first connection never opens', async () => {
    renderHook(() => useEventStream('s1'));

    await seconds(45);

    expect(sources).toHaveLength(2);
    expect(sources[0]?.closed).toBe(true);
  });

  it('stays open when an agent finished a round that its run may send back', async () => {
    const { result } = renderHook(() => useEventStream('s1'));
    latest().say('open');
    latest().say('message', frame(1, 'completed'));
    await seconds(1);
    latest().say('message', frame(2, 'running'));
    await seconds(1);

    expect(latest().closed).toBe(false);
    expect(result.current.events.map((event) => event.id)).toEqual([1, 2]);
  });

  it('is not opened again once the session ended or the page left it', async () => {
    const ended = renderHook(() => useEventStream('s1'));
    latest().say('open');
    latest().say('message', frame(1, 'completed'));
    latest().say('over');
    await seconds(90);
    ended.unmount();
    const left = renderHook(() => useEventStream('s1'));
    latest().say('open');
    left.unmount();
    await seconds(90);

    expect(sources).toHaveLength(2);
    expect(sources.every((source) => source.closed)).toBe(true);
  });
});
