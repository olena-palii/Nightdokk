import type { ProviderId, ProviderLimit } from './types';

export const COMPANY_NAMES: Record<ProviderId, string> = { claude: 'Claude', codex: 'Codex', antigravity: 'Antigravity' };

export interface CompanyAccount {
  provider: ProviderId;
  plan: string;
  on: boolean;
  signedIn: boolean;
}

export type CompanyState = 'off' | 'signedOut' | 'noLimit' | 'works';

export function companyState({ on, signedIn }: CompanyAccount, limit: ProviderLimit | undefined): CompanyState {
  if (!on) return 'off';
  if (!signedIn) return 'signedOut';
  return limit?.reachedResetsIn === undefined ? 'works' : 'noLimit';
}

export const canSwitchOff = (accounts: readonly CompanyAccount[], provider: ProviderId) =>
  accounts.some((account) => account.on && account.provider !== provider);

export function limitsOfAccounts(limits: readonly ProviderLimit[], accounts: readonly CompanyAccount[]): ProviderLimit[] {
  return limits.map((limit) => {
    const account = accounts.find(({ provider }) => provider === limit.provider);
    if (!account || (account.on && account.signedIn)) return limit;
    const gone = { provider: limit.provider, windows: null };
    return account.on ? { ...gone, signIn: 'missing' } : { ...gone, off: true };
  });
}
