import { expect, it } from 'vitest';
import { canSwitchOff, companyState, limitsOfAccounts, type CompanyAccount } from './companies';
import type { ProviderLimit } from './types';

const account = (change: Partial<CompanyAccount> = {}): CompanyAccount => ({
  provider: 'codex',
  plan: 'Plus',
  on: true,
  signedIn: true,
  ...change,
});

const full: ProviderLimit = { provider: 'codex', windows: null, reachedResetsIn: '38m' };

it('puts off before signed out, and signed out before a limit', () => {
  expect(companyState(account({ on: false, signedIn: false }), full)).toBe('off');
  expect(companyState(account({ signedIn: false }), full)).toBe('signedOut');
  expect(companyState(account(), full)).toBe('noLimit');
  expect(companyState(account(), { provider: 'codex', windows: null })).toBe('works');
});

it('keeps one company on', () => {
  const other = account({ provider: 'claude' });
  expect(canSwitchOff([account(), other], 'codex')).toBe(true);
  expect(canSwitchOff([account(), { ...other, on: false }], 'codex')).toBe(false);
});

it('shows the limits of a company that works, and drops them for one that is off or signed out', () => {
  expect(limitsOfAccounts([full], [account()])).toEqual([full]);
  expect(limitsOfAccounts([full], [account({ on: false })])).toEqual([{ provider: 'codex', windows: null, off: true }]);
  expect(limitsOfAccounts([full], [account({ signedIn: false })])).toEqual([{ provider: 'codex', windows: null, signIn: 'missing' }]);
});
