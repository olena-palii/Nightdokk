import fc from 'fast-check';
import { expect, it } from 'vitest';
import { INITIAL_RUNS } from '@/mocks/mockData';
import type { CompanyAccount } from './companies';
import { companyOfRun, withCompanyReasons } from './companyRuns';
import type { ModelSettings } from './models';
import { runModelIds, runModels } from './types';

const accounts = fc
  .tuple(
    ...(['claude', 'codex', 'antigravity'] as const).map((provider) =>
      fc.record({ provider: fc.constant(provider), plan: fc.constant('Max'), on: fc.boolean(), signedIn: fc.boolean() }),
    ),
  )
  .map((list): CompanyAccount[] => list);
const list = fc.uniqueArray(fc.constantFrom(...runModelIds), { minLength: 1, maxLength: 3 });
const models: fc.Arbitrary<ModelSettings> = fc.record({ all: list, row: list }).map(({ all, row }) => {
  const block = { all, projects: {} };
  return { blocks: { runs: block, managers: block, lead: block }, replacements: [{ id: 'row', models: row }] };
});

it('changes only runs of a company that is off or signed out, and hands work to no such company', () => {
  fc.assert(
    fc.property(accounts, models, (known, settings) => {
      const usable = (provider: string) => known.some((account) => account.provider === provider && account.on && account.signedIn);
      const shownRuns = withCompanyReasons(INITIAL_RUNS, { accounts: known, limits: [] }, { models: settings, waitMin: 30 });
      for (const [index, shown] of shownRuns.entries()) {
        const run = INITIAL_RUNS[index];
        if (!run) throw new Error('A run appeared from nowhere');
        if (usable(companyOfRun(run))) expect(shown).toBe(run);
        if (run.status.state === 'paused_limit' && shown.status.state === 'running') {
          expect(usable(runModels[shown.model].provider)).toBe(true);
        }
      }
    }),
  );
});
