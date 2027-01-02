import { COMPANY_NAMES, canSwitchOff } from '@/domain/companies';
import { RecordLink } from '@/features/linked-text/RecordLink';
import { useAccountsStore } from '@/store/accounts';
import { Button, TroubleNote } from '@/ui';

export function SignedOutCompanies() {
  const store = useAccountsStore();
  const signedOut = store?.accounts.filter((account) => account.on && !account.signedIn) ?? [];
  return signedOut.map(({ provider }) => (
    <div key={provider} className="flex flex-wrap items-center gap-2">
      <TroubleNote tone="attention">{COMPANY_NAMES[provider]} is signed out</TroubleNote>
      <RecordLink to={{ page: 'settings', section: 'accounts' }}>Open Accounts</RecordLink>
      {store && canSwitchOff(store.accounts, provider) && (
        <Button size="sm" aria-label={`Switch off ${COMPANY_NAMES[provider]}`} onClick={() => store.setOn(provider, false)}>
          Switch off
        </Button>
      )}
    </div>
  ));
}
