import { describe, expect, it } from 'vitest';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { decideToolCall } from './decideToolCall';

const run110 = INITIAL_RUNS.find(({ id }) => id === 'run-110');
const run101 = INITIAL_RUNS.find(({ id }) => id === 'run-101');

describe('decideToolCall', () => {
  it('lets an Nightdokk session go on after you allow its command', () => {
    if (!run110) throw new Error('run-110 is missing');
    const next = decideToolCall(run110, 'call-110-1', true);
    expect(next.status).toEqual({ state: 'running' });
    expect(next.steps.map((step) => step.state)).toEqual(['running']);
    const call = next.stream.find((event) => 'call' in event && event.call?.id === 'call-110-1');
    expect(call && 'call' in call ? call.call : null).toMatchObject({ status: 'done', approval: { approved: true } });
  });

  it('records a denial with its reason, and the agent answers it', () => {
    if (!run110) throw new Error('run-110 is missing');
    const next = decideToolCall(run110, 'call-110-1', false, 'Push after review');
    expect(next.stream.at(-1)?.text).toContain('Push after review');
  });

  it('changes nothing for a session started elsewhere, or for an unknown call', () => {
    if (!run110 || !run101) throw new Error('a run is missing');
    expect(decideToolCall({ ...run101 }, 'any', true).stream).toBe(run101.stream);
    expect(decideToolCall(run110, 'call-unknown', true)).toBe(run110);
  });
});
