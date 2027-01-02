import { useMemo, useState } from 'react';
import { canSwitchOff, type CompanyAccount } from '@/domain/companies';
import type { ProviderId } from '@/domain/types';
import { accountsAtAddress } from '@/mocks/companies';
import type { AccountsStore } from '@/store/accounts';

export function useMockAccounts() {
  const [accounts, setAccounts] = useState(() => accountsAtAddress(window.location.search));
  const store = useMemo<AccountsStore>(() => {
    const change = (provider: ProviderId, next: Partial<CompanyAccount>) =>
      setAccounts((all) => all.map((account) => (account.provider === provider ? { ...account, ...next } : account)));
    return {
      accounts,
      setOn: (provider, on) => {
        if (on || canSwitchOff(accounts, provider)) change(provider, { on });
      },
      setSignedIn: (provider, signedIn) => change(provider, { signedIn }),
    };
  }, [accounts]);
  return { store };
}
