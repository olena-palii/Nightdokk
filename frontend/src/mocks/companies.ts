import type { CompanyAccount } from '@/domain/companies';

const INITIAL_ACCOUNTS: readonly CompanyAccount[] = [
  { provider: 'claude', plan: 'Max', on: true, signedIn: true },
  { provider: 'codex', plan: 'Plus', on: true, signedIn: true },
  { provider: 'antigravity', plan: 'Pro', on: true, signedIn: false },
];

export function accountsAtAddress(search: string): CompanyAccount[] {
  const allOut = new URLSearchParams(search).get('accounts') === 'signed-out';
  return INITIAL_ACCOUNTS.map((account) => (allOut ? { ...account, signedIn: false } : account));
}
