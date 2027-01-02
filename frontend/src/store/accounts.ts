import type { CompanyAccount } from '@/domain/companies';
import type { ProviderId } from '@/domain/types';
import { createOptionalSlice } from './createSlice';

export interface AccountsStore {
  accounts: readonly CompanyAccount[];
  setOn: (provider: ProviderId, on: boolean) => void;
  setSignedIn: (provider: ProviderId, signedIn: boolean) => void;
}

export const [useAccountsStore, provideAccounts] = createOptionalSlice<AccountsStore>();

export function useIsOff(): (provider: ProviderId) => boolean {
  const accounts = useAccountsStore()?.accounts;
  return (provider) => accounts?.some((account) => account.provider === provider && !account.on) ?? false;
}
