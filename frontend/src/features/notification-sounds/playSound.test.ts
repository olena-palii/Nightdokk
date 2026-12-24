import { afterEach, describe, expect, it, vi } from 'vitest';
import { soundEvents } from '@/domain/types';
import { playSound } from './playSound';

function stubAudio(state: AudioContextState, resume: () => Promise<void>) {
  const frequencies: number[] = [];
  const gains: number[] = [];
  const close = vi.fn(() => Promise.resolve());
  class FakeAudioContext {
    state = state;
    currentTime = 0;
    destination = {};
    resume = resume;
    close = close;
    createOscillator() {
      return {
        type: 'sine',
        frequency: { setValueAtTime: (value: number) => frequencies.push(value) },
        connect: () => {},
        start: () => {},
        onended: () => {},
        stop() {
          this.onended();
        },
      };
    }
    createGain() {
      return {
        gain: {
          setValueAtTime: () => {},
          linearRampToValueAtTime: (value: number) => gains.push(value),
        },
        connect: () => {},
      };
    }
  }
  vi.stubGlobal('AudioContext', FakeAudioContext);
  return { frequencies, gains, close };
}

describe('playSound', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('plays a different melody for each event', async () => {
    const melodies = new Set<string>();
    for (const event of soundEvents) {
      const audio = stubAudio('running', () => Promise.resolve());
      expect(await playSound(event, 1)).toBe(true);
      expect(audio.close).toHaveBeenCalledOnce();
      melodies.add(audio.frequencies.join());
    }
    expect(melodies.size).toBe(soundEvents.length);
  });

  it('is quieter at a lower volume', async () => {
    const loud = stubAudio('running', () => Promise.resolve());
    await playSound('request', 1);
    const quiet = stubAudio('running', () => Promise.resolve());
    await playSound('request', 0.2);
    expect(Math.max(...quiet.gains)).toBeLessThan(Math.max(...loud.gains));
  });

  it('reports failure when the browser has no audio', async () => {
    vi.stubGlobal('AudioContext', undefined);
    expect(await playSound('request', 1)).toBe(false);
  });

  it('gives up when audio stays blocked before the first click', async () => {
    vi.useFakeTimers();
    const audio = stubAudio('suspended', () => new Promise<void>(() => {}));
    const result = playSound('request', 1);
    await vi.runAllTimersAsync();
    expect(await result).toBe(false);
    expect(audio.close).toHaveBeenCalledOnce();
    expect(audio.frequencies).toEqual([]);
  });
});
