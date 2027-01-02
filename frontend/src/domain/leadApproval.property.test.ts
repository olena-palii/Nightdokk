import fc from 'fast-check';
import { describe, it } from 'vitest';
import { INITIAL_DESIGNS } from '@/mocks/designs';
import { leadApproval } from './designQuestions';
import { isClosed, openQuestions, waitsForYou } from './designs';
import { lastApproval } from './designText';

const design = fc.constantFrom(...INITIAL_DESIGNS);
const approver = fc.constantFrom('you' as const, 'auto' as const, 'lead' as const);
const AT = '2026-12-14 09:00';

describe('the approval of the lead', () => {
  it('changes nothing with Always you, never twice, and never a closed design or an idea', () => {
    fc.assert(
      fc.property(design, approver, (item, setting) => {
        const once = leadApproval(item, setting, 'Lead', AT);
        const untouched = setting === 'you' || isClosed(item) || item.status === 'idea';
        return (!untouched || once === item) && leadApproval(once, setting, 'Lead', AT) === once;
      }),
    );
  });

  it('leaves you only questions with Auto, and nothing with Always the lead', () => {
    fc.assert(
      fc.property(design, (item) => {
        const auto = leadApproval(item, 'auto', 'Lead', AT);
        const lead = leadApproval(item, 'lead', 'Lead', AT);
        const asked = openQuestions(auto).length > 0;
        return (asked || !waitsForYou(auto)) && !waitsForYou(lead) && (!asked || lastApproval(auto) === lastApproval(item));
      }),
    );
  });
});
