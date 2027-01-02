import fc from 'fast-check';
import { describe, it } from 'vitest';
import { answerProblem, confirmedRollback, problemIn, saysYes, type RollbackTarget } from './leadRollback';

const starter = fc.constantFrom('you' as const, 'auto' as const, 'agents' as const);
const target: fc.Arbitrary<RollbackTarget> = fc.oneof(
  fc.record({ title: fc.string(), state: fc.constantFrom('open' as const, 'gone' as const, 'old' as const) }),
  fc.record({ title: fc.string(), state: fc.constant('stuck' as const), why: fc.string() }),
);

describe('the lead and a reported problem', () => {
  it('rolls back only a change that can be rolled back, never by itself with Always you, and unproven on Auto only after it asked', () => {
    fc.assert(
      fc.property(starter, fc.boolean(), target, (who, proven, change) => {
        const { rollBack, asks } = answerProblem(who, proven, change);
        const may = change.state === 'open' && (who === 'agents' || (who === 'auto' && proven));
        return (rollBack === true) === may && (asks === true) === (change.state === 'open' && who === 'auto' && !proven);
      }),
    );
  });

  it('does what it asked about only when that is still possible and still allowed', () => {
    fc.assert(
      fc.property(
        starter,
        target,
        (who, change) => (confirmedRollback(who, change).rollBack === true) === (who !== 'you' && change.state === 'open'),
      ),
    );
  });

  it('takes only a whole yes for an answer', () => {
    fc.assert(
      fc.property(fc.constantFrom('yes', 'Yes, please', 'do it'), fc.constantFrom(' but not now', ' thanks', '? no'), (yes, rest) => {
        return saysYes(yes) && !saysYes(yes + rest);
      }),
    );
  });

  it('finds a problem only when a report has all of its words', () => {
    const words = ['queue', 'run', 'chat'];
    fc.assert(
      fc.property(fc.subarray(words), fc.subarray(words, { minLength: 1 }), fc.boolean(), (said, needed, question) => {
        const message = `the ${said.join(' and the ')} broke${question ? '?' : '.'}`;
        const found = problemIn(message, [{ says: '', words: needed, target: 'a', proven: true }]);
        return (found !== null) === (!question && needed.every((word) => said.includes(word)));
      }),
    );
  });
});
