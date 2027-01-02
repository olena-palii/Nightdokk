import fc from 'fast-check';
import { describe, it } from 'vitest';
import { INITIAL_DESIGNS } from '@/mocks/designs';
import { leadApproval } from './designQuestions';
import { openQuestions, waitsForYou } from './designs';
import { lastApproval } from './designText';

const design = fc.constantFrom(...INITIAL_DESIGNS);
const approver = fc.constantFrom('you' as const, 'auto' as const, 'agents' as const);
const AT = '2026-12-14 09:00';

describe('the approval of the lead', () => {
  it('changes nothing with Always you, never twice, and never the design of a done story', () => {
    fc.assert(
      fc.property(design, approver, fc.boolean(), (item, setting, finished) => {
        const once = leadApproval(item, { approver: setting, lead: 'Lead' }, AT, finished);
        const untouched = setting === 'you' || finished;
        return (!untouched || once === item) && leadApproval(once, { approver: setting, lead: 'Lead' }, AT, finished) === once;
      }),
    );
  });

  it('leaves you only questions with Auto, and nothing with Always the agents', () => {
    fc.assert(
      fc.property(design, (item) => {
        const auto = leadApproval(item, { approver: 'auto', lead: 'Lead' }, AT, false);
        const lead = leadApproval(item, { approver: 'agents', lead: 'Lead' }, AT, false);
        const asked = openQuestions(auto, false).length > 0;
        return (asked || !waitsForYou(auto, false)) && !waitsForYou(lead, false) && (!asked || lastApproval(auto) === lastApproval(item));
      }),
    );
  });
});
