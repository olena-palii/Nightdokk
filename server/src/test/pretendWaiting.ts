import { vi } from 'vitest';

export function pretendWaiting() {
  let time = 0;
  return {
    now: () => time,
    pass: (milliseconds: number): void => void (time += milliseconds),
    pause: vi.fn((milliseconds: number): Promise<void> => {
      time += milliseconds;
      return Promise.resolve();
    }),
  };
}
