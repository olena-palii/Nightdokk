import fc from 'fast-check';
import { expect, it } from 'vitest';
import { runSignal } from './stages';
import { ticketSignal } from './ticketSignal';
import { boardColumns, type Run } from './types';

const run = fc
  .constantFrom('queued', 'running', 'waiting_input', 'failed', 'cancelled', 'completed')
  .map((state) => ({ status: { state }, steps: [], pr: null }) as unknown as Run);

it('shows the state of the run, and the status of the ticket only when it has no run', () => {
  fc.assert(
    fc.property(fc.constantFrom(...boardColumns), run, (column, itsRun) => {
      expect(ticketSignal(column, itsRun)).toEqual(runSignal(itsRun));
      if (itsRun.status.state === 'cancelled') expect(ticketSignal(column, itsRun).state).not.toBe('done');
      expect(ticketSignal(column, null).state === 'done').toBe(column === 'done');
      expect(ticketSignal(column, null).state === 'working').toBe(column === 'doing');
      expect(ticketSignal(column, null).state === 'review_ready').toBe(column === 'review');
    }),
  );
});
