import { expect, it } from 'vitest';
import { formatStageLimits } from './stageData';

it('writes how many times a step may start before its time and tokens', () =>
  expect(formatStageLimits({ maxStarts: 2, maxMinutes: 10, maxTokens: 30_000 })).toBe('2 starts · 10m · 30k tok'));

it('writes one start in the singular', () => expect(formatStageLimits({ maxStarts: 1 })).toBe('1 start'));

it('writes nothing for no limits', () => expect(formatStageLimits({})).toBeNull());
