import fc from 'fast-check';
import { expect, it } from 'vitest';
import { INITIAL_RUNS } from '@/mocks/mockData';
import type { CompanyAccount } from './companies';
import { companyOfRun, withCompanyReasons } from './companyRuns';
import { runModelIds, runModels } from './types';

const accounts = fc
  .tuple(
    ...(['claude', 'codex', 'antigravity'] as const).map((provider) =>
      fc.record({ provider: fc.constant(provider), plan: fc.constant('Max'), on: fc.boolean(), signedIn: fc.boolean() }),
    ),
  )
  .map((list): CompanyAccount[] => list);
const fallback = fc.option(fc.constantFrom(...runModelIds), { nil: undefined });

it('changes only runs of a company that is off or signed out, and hands work to no such company', () => {
  fc.assert(
    fc.property(accounts, fallback, (known, next) => {
      const usable = (provider: string) => known.some((account) => account.provider === provider && account.on && account.signedIn);
      for (const [index, shown] of withCompanyReasons(INITIAL_RUNS, { accounts: known, limits: [] }, () => next).entries()) {
        const run = INITIAL_RUNS[index];
        if (!run) throw new Error('A run appeared from nowhere');
        if (usable(companyOfRun(run))) expect(shown).toBe(run);
        if (run.status.state === 'paused_limit' && shown.status.state === 'running') {
          if (next === undefined) throw new Error('Work went on without a fallback');
          expect(usable(runModels[next].provider)).toBe(true);
        }
      }
    }),
  );
});
