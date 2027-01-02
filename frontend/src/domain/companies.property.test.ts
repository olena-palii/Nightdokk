import fc from 'fast-check';
import { expect, it } from 'vitest';
import { canSwitchOff, limitsOfAccounts, type CompanyAccount } from './companies';
import type { ProviderLimit } from './types';

const PROVIDERS = ['claude', 'codex', 'antigravity'] as const;

const provider = fc.constantFrom(...PROVIDERS);
const accounts = fc
  .tuple(
    ...PROVIDERS.map((name) => fc.record({ provider: fc.constant(name), plan: fc.string(), on: fc.boolean(), signedIn: fc.boolean() })),
  )
  .map((list): CompanyAccount[] => list);
const limits: ProviderLimit[] = PROVIDERS.map((name) => ({ provider: name, windows: null, reachedResetsIn: '1h' }));

it('keeps at least one company on, whatever is switched', () => {
  fc.assert(
    fc.property(fc.array(fc.tuple(provider, fc.boolean())), (presses) => {
      let known: CompanyAccount[] = PROVIDERS.map((name) => ({ provider: name, plan: 'Max', on: true, signedIn: true }));
      for (const [pressed, on] of presses) {
        if (!on && !canSwitchOff(known, pressed)) continue;
        known = known.map((account) => (account.provider === pressed ? { ...account, on } : account));
      }
      expect(known.some((account) => account.on)).toBe(true);
    }),
  );
});

it('shows a limit only for a company that is on and signed in', () => {
  fc.assert(
    fc.property(accounts, (known) => {
      const shown = limitsOfAccounts(limits, known);
      expect(shown.map((limit) => limit.provider)).toEqual([...PROVIDERS]);
      for (const [index, { on, signedIn }] of known.entries()) {
        expect(shown[index]?.reachedResetsIn).toBe(on && signedIn ? '1h' : undefined);
        expect(shown[index]?.off ?? false).toBe(!on);
        expect(shown[index]?.signIn).toBe(on && !signedIn ? 'missing' : undefined);
      }
    }),
  );
});
