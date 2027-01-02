import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createRun } from '@/mocks/createRun';
import { memoryTakenText, withQueueReasons } from './queue';
import type { Run } from './types';

const seeds = fc.array(
  fc.record({
    kind: fc.constantFrom<Run['kind']>('orchestrator', 'job'),
    state: fc.constantFrom<Run['status']['state']>('running', 'provisioning', 'queued', 'waiting_input', 'failed'),
    updatedMinAgo: fc.nat(30),
    queuedMinAgo: fc.nat(30),
  }),
  { maxLength: 8 },
);

type Seed = { kind: Run['kind']; state: Run['status']['state']; updatedMinAgo: number; queuedMinAgo: number };

const toRuns = (list: Seed[]): Run[] =>
  list.map(({ kind, state, updatedMinAgo, queuedMinAgo }, index) => ({
    ...createRun({
      id: `run-${String(index)}`,
      projectId: 'nightdokk',
      title: 'Task',
      model: 'claude-sonnet',
      effort: 'medium',
      status: { state: 'queued' },
      stage: 'work',
      now: 'Before',
      branch: 'b',
      updatedMinAgo,
    }),
    kind,
    queuedMinAgo,
    status: { state } as Run['status'],
  }));

const server = fc.record({ runsAtOnce: fc.integer({ min: 1, max: 6 }), freeMemoryGb: fc.constantFrom(0.5, 1.2, 2, 8) });

const isRun = ({ kind }: Run) => kind === 'orchestrator';
const isWorking = (run: Run) => isRun(run) && (run.status.state === 'running' || run.status.state === 'provisioning');
const isWaiting = (run: Run) => isRun(run) && run.status.state === 'queued';

describe('the reasons of a queue', () => {
  it('stand only on waiting runs, and one run at most names what is missing, the others wait behind it', () => {
    fc.assert(
      fc.property(seeds, server, (list, load) => {
        const runs = toRuns(list);
        const after = withQueueReasons(runs, load, ({ id }) => id);
        const changed = after.filter((run, index) => run.now !== runs[index]?.now);
        const held = runs.filter(isWorking).length >= load.runsAtOnce || load.freeMemoryGb < 2;
        const waiting = after.filter(isWaiting);
        expect(changed).toEqual(held ? waiting : []);
        if (!changed.length) return;
        const heads = waiting.filter((run) => /^Waits for (a place|memory):/.test(run.now));
        expect(heads).toHaveLength(1);
        const [head] = heads;
        expect(head?.queuedMinAgo).toBe(Math.max(...waiting.map((run) => run.queuedMinAgo ?? 0)));
        for (const run of waiting) if (run !== head) expect(run.now).toBe(`Waits behind ${head?.id ?? ''}`);
      }),
    );
  });

  it('blames another program only while no run works', () => {
    fc.assert(
      fc.property(seeds, server, (list, load) => {
        const runs = toRuns(list);
        const expected = load.freeMemoryGb < 2 && !runs.some(isWorking) && runs.some(isWaiting);
        expect(memoryTakenText(runs, load) !== null).toBe(expected);
      }),
    );
  });
});
