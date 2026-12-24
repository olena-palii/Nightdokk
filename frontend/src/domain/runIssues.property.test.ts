import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { ISSUE_LIMITS, tagProblem } from './runIssues';

describe('tagProblem', () => {
  it('accepts any list within the limits', () => {
    fc.assert(
      fc.property(fc.array(fc.string({ maxLength: ISSUE_LIMITS.tag }), { maxLength: ISSUE_LIMITS.tags }), (tags) => {
        expect(tagProblem(tags)).toBeNull();
      }),
    );
  });

  it('names the tags in its message when there are too many or one is too long', () => {
    fc.assert(
      fc.property(fc.array(fc.string({ maxLength: 5 }), { minLength: ISSUE_LIMITS.tags + 1, maxLength: ISSUE_LIMITS.tags + 5 }), (tags) => {
        expect(tagProblem(tags)).toMatch(/^Tags:/);
      }),
    );
    fc.assert(
      fc.property(fc.string({ minLength: ISSUE_LIMITS.tag + 1, maxLength: ISSUE_LIMITS.tag + 20 }), (tag) => {
        expect(tagProblem([tag])).toMatch(/^Tags:/);
      }),
    );
  });
});
