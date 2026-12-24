import fc from 'fast-check';
import { describe, it } from 'vitest';
import {
  formatRunsQuery,
  holdOrder,
  parseRunsQuery,
  RUN_STAGES,
  RUN_FILTERS,
  RUN_SORTS,
  splitTags,
  visibleRuns,
  type ListedRun,
  type ListedState,
} from './orchestratorRuns';

const states: ListedState[] = [
  'queued',
  'provisioning',
  'running',
  'waiting_input',
  'paused_limit',
  'paused_user',
  'completed',
  'failed',
  'cancelled',
];

const instant = fc
  .date({ min: new Date('2026-01-01'), max: new Date('2026-12-31'), noInvalidDate: true })
  .map((date) => date.toISOString());

const runs: fc.Arbitrary<ListedRun[]> = fc.uniqueArray(
  fc.record({
    id: fc.uuid(),
    title: fc.string(),
    state: fc.constantFrom(...states),
    reason: fc.constant(null),
    stage: fc.constantFrom(...RUN_STAGES),
    current_step_id: fc.constant(null),
    usage: fc.record({ input_tokens: fc.nat(), output_tokens: fc.nat() }),
    created_at: instant,
    started_at: fc.constant(null),
    finished_at: fc.constant(null),
    updated_at: instant,
  }),
  { selector: (run) => run.id },
);

const queries = fc.record({ filter: fc.constantFrom(...RUN_FILTERS), sort: fc.constantFrom(...RUN_SORTS) });

describe('orchestrator runs list', () => {
  it('reads back every query it writes', () => {
    fc.assert(fc.property(queries, (query) => JSON.stringify(parseRunsQuery(formatRunsQuery(query))) === JSON.stringify(query)));
  });

  it('never loses or repeats a run when it holds the order, and the held rows keep their index', () => {
    fc.assert(
      fc.property(runs, runs, (before, after) => {
        const held = holdOrder(
          before.map((run) => run.id),
          after,
        );
        const kept = before.map((run) => run.id).filter((id) => after.some((run) => run.id === id));
        const sameCount = held.length === after.length && new Set(held.map((run) => run.id)).size === after.length;
        return sameCount && kept.every((id, index) => held[index]?.id === id);
      }),
    );
  });

  it('puts every run that needs you before the ones that do not', () => {
    fc.assert(
      fc.property(runs, (list) => {
        const shown = visibleRuns(list, { filter: 'all', sort: 'needs-you' }).map(
          (run) => run.state === 'waiting_input' || run.state === 'failed',
        );
        return shown.every((needs, index) => needs || !shown.slice(index).some(Boolean));
      }),
    );
  });
});

describe('splitTags', () => {
  it('gives trimmed, non-empty tags that survive being joined and split again', () => {
    fc.assert(
      fc.property(fc.string(), (text) => {
        const tags = splitTags(text);
        return (
          tags.every((tag) => tag !== '' && tag === tag.trim() && !tag.includes(',')) &&
          splitTags(tags.join(',')).join('|') === tags.join('|')
        );
      }),
    );
  });
});
