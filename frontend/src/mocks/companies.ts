import type { CompanyAccount } from '@/domain/companies';
import type { ProviderLimit } from '@/domain/types';

const INITIAL_ACCOUNTS: readonly CompanyAccount[] = [
  { provider: 'claude', plan: 'Max', on: true, signedIn: true },
  { provider: 'codex', plan: 'Plus', on: true, signedIn: true },
  { provider: 'antigravity', plan: 'Pro', on: true, signedIn: false },
];

export function accountsAtAddress(search: string): CompanyAccount[] {
  const allOut = new URLSearchParams(search).get('accounts') === 'signed-out';
  return INITIAL_ACCOUNTS.map((account) => (allOut ? { ...account, signedIn: false } : account));
}

export function limitsAtAddress(search: string, limits: readonly ProviderLimit[]): ProviderLimit[] {
  if (new URLSearchParams(search).get('claude') !== 'no-limit') return [...limits];
  return limits.map((limit) =>
    limit.provider === 'claude'
      ? {
          ...limit,
          windows: limit.windows?.map((window) => (window.kind === '5h' ? { ...window, remainingPct: 0, resetsIn: '9h' } : window)) ?? null,
          reachedResetsIn: '9h',
          reachedUntil: '06:00',
        }
      : limit,
  );
}
