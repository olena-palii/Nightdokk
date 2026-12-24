import fc from 'fast-check';
import { describe, it } from 'vitest';
import { whyDetail } from './runDetails';

const run = fc.record({
  current_step_id: fc.option(fc.string({ minLength: 1 }), { nil: null }),
  question: fc.option(fc.record({ session_id: fc.uuid(), id: fc.integer({ min: 1 }), prompt: fc.string() }), { nil: null }),
});

describe('whyDetail', () => {
  it('keeps the given reason when nothing is asked', () => {
    fc.assert(
      fc.property(run, fc.string(), (given, fallback) => {
        return given.question !== null || whyDetail(given, fallback) === fallback;
      }),
    );
  });

  it('says the run waits for your answer, and where, when a question is open', () => {
    fc.assert(
      fc.property(run, fc.string(), (given, fallback) => {
        if (given.question === null) return true;
        const line = whyDetail(given, fallback);
        return line.startsWith('Waiting for your answer') && (given.current_step_id === null || line.endsWith(given.current_step_id));
      }),
    );
  });
});
