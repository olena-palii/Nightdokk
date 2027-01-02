import fc from 'fast-check';
import { describe, it } from 'vitest';
import { answerProblem, confirmedRollback, problemIn, type RollbackTarget } from './leadRollback';

const starter = fc.constantFrom('you' as const, 'auto' as const, 'lead' as const);
const target: fc.Arbitrary<RollbackTarget> = fc.oneof(
  fc.record({ title: fc.string(), state: fc.constantFrom('open' as const, 'gone' as const, 'old' as const) }),
  fc.record({ title: fc.string(), state: fc.constant('stuck' as const), why: fc.string() }),
);

describe('the lead and a reported problem', () => {
  it('rolls back only a change that can be rolled back, never by itself with Always you, and unproven on Auto only after it asked', () => {
    fc.assert(
      fc.property(starter, fc.boolean(), target, (who, proven, change) => {
        const { rollBack, asks } = answerProblem(who, proven, change);
        const may = change.state === 'open' && (who === 'lead' || (who === 'auto' && proven));
        return (rollBack === true) === may && (asks === true) === (change.state === 'open' && who === 'auto' && !proven);
      }),
    );
  });

  it('does what it asked about only when that is still possible', () => {
    fc.assert(fc.property(target, (change) => (confirmedRollback(change).rollBack === true) === (change.state === 'open')));
  });

  it('finds a problem only when the message has all of its words', () => {
    fc.assert(
      fc.property(fc.string(), fc.array(fc.constantFrom('queue', 'run', 'chat'), { minLength: 1 }), (message, words) => {
        const found = problemIn(message, [{ says: '', words, target: 'a', proven: true }]);
        return (found !== null) === words.every((word) => message.toLowerCase().includes(word));
      }),
    );
  });
});
