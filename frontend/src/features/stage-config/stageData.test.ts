import { expect, it } from 'vitest';
import { formatStageLimits } from './stageData';

it('writes how many times a step may start before its time and tokens', () =>
  expect(formatStageLimits({ maxRounds: 2, maxMinutes: 10, maxTokens: 30_000 })).toBe('2 rounds · 10m · 30k tok'));

it('writes one round in the singular', () => expect(formatStageLimits({ maxRounds: 1 })).toBe('1 round'));

it('writes nothing for no limits', () => expect(formatStageLimits({})).toBeNull());
