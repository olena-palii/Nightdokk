import fc from 'fast-check';
import { describe, it } from 'vitest';
import { originLine } from './runIssues';

const origin = fc.record({ stage: fc.string(), step: fc.string(), agent: fc.uuid(), version: fc.integer({ min: 1 }) });

describe('originLine', () => {
  it('names the stage, the step and the version in this order, and leaves the agent out', () => {
    fc.assert(
      fc.property(origin, (given) => {
        const line = originLine(given);
        const rest = line.slice(given.stage.length);
        return (
          line.startsWith(given.stage) &&
          rest.includes(given.step) &&
          line.endsWith(`v${String(given.version)}`) &&
          !line.includes(given.agent)
        );
      }),
    );
  });
});
