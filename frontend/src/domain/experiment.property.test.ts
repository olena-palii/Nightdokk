import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { coreFocusMetrics, experimentStartingToday, readFocusMetric, type ExperimentCategory } from './experiment';
import { TODAY } from './today';

const categories: ExperimentCategory[] = ['skill', 'agent', 'workflow', 'ci-tooling', 'model', 'rules'];

describe('readFocusMetric', () => {
  it('reads every core metric as itself', () => {
    fc.assert(
      fc.property(fc.constantFrom(...coreFocusMetrics), (metric) => {
        expect(readFocusMetric(metric)).toEqual({ kind: 'core', metric });
      }),
    );
  });

  it('reads an issue metric back to the tag it was made from, whatever the tag holds', () => {
    fc.assert(
      fc.property(fc.string(), (tag) => {
        expect(readFocusMetric(`issue:${tag}`)).toEqual({ kind: 'issue', tag });
      }),
    );
  });
});

describe('experimentStartingToday', () => {
  it('keeps every given field and starts the experiment active at nine today', () => {
    fc.assert(
      fc.property(
        fc.record({
          title: fc.string(),
          category: fc.constantFrom(...categories),
          projectIds: fc.array(fc.string()),
          agentTags: fc.array(fc.string()),
          issueTags: fc.array(fc.string()),
          notes: fc.option(fc.string(), { nil: undefined }),
        }),
        (fields) => {
          const started = experimentStartingToday(fields);
          expect(started).toMatchObject({ ...fields, status: 'active', startAt: `${TODAY}T09:00` });
          expect(started).not.toHaveProperty('endAt');
          expect(started).not.toHaveProperty('id');
        },
      ),
    );
  });
});
