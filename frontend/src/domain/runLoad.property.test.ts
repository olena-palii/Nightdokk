import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { loadResources, loadShare, summarizeLoad } from './runLoad';

const ceiling = { cpu: 2, memoryGb: 4 };
const amount = fc.double({ min: 0, max: 8, noNaN: true });
const load = fc.record({ cpu: amount, memoryGb: amount });
const steps = fc.array(fc.record({ stepId: fc.uuid(), peak: load, current: fc.option(load) }), { minLength: 1 });

describe('run load', () => {
  it('never reports a peak below the current load, and only peaks of its own steps', () => {
    fc.assert(
      fc.property(steps, (samples) => {
        const result = summarizeLoad(ceiling, samples);
        for (const resource of loadResources) {
          expect(result?.peak[resource].value).toBeGreaterThanOrEqual(result?.current?.[resource] ?? 0);
          expect(samples.map((sample) => sample.stepId)).toContain(result?.peak[resource].stepId);
        }
      }),
    );
  });

  it('keeps every share within 0 and 100 percent', () => {
    fc.assert(
      fc.property(fc.double({ noNaN: true }), fc.integer({ min: 1, max: 64 }), (value, limit) => {
        const share = loadShare(value, limit);
        expect(share).toBeGreaterThanOrEqual(0);
        expect(share).toBeLessThanOrEqual(100);
      }),
    );
  });
});
