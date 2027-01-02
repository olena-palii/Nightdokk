import { useCallback, useId, useState } from 'react';
import { agentsAtWork } from '@/domain/companyRuns';
import { COMPANY_NAMES, canSwitchOff, companyState, type CompanyAccount, type CompanyState } from '@/domain/companies';
import type { ProviderLimit } from '@/domain/types';
import { ProviderIcon } from '@/features/ai-limits/ProviderLabel';
import { useAccountsStore, type AccountsStore } from '@/store/accounts';
import { useLimitsStore } from '@/store/limits';
import { useRunsStore } from '@/store/runs';
import { Button, Dialog, Panel, StateMark, Switch, cx, type StageBoxState } from '@/ui';
import { SignInSteps } from './SignInSteps';

type RowState = CompanyState | 'signingIn';

const MARKS: Record<RowState, StageBoxState> = {
  works: 'done',
  signedOut: 'failed',
  noLimit: 'paused',
  off: 'cancelled',
  signingIn: 'working',
};

function stateText(state: RowState, plan: string, limit: ProviderLimit | undefined): string {
  if (state === 'works') return `Works · ${plan}`;
  if (state === 'noLimit') return limit?.reachedUntil ? `No limit left, until ${limit.reachedUntil}` : 'No limit left';
  return { signedOut: 'Signed out', off: 'Off', signingIn: 'Signing in' }[state];
}

function SignOutDialog({ name, agents, onClose, onSignOut }: { name: string; agents: number; onClose: () => void; onSignOut: () => void }) {
  const works = agents === 1 ? '1 agent works' : `${String(agents)} agents work`;
  return (
    <Dialog
      open
      title={`Sign out of ${name}?`}
      onClose={onClose}
      footer={
        <>
          <Button size="sm" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button size="sm" variant="danger" onClick={onSignOut}>
            Sign out
          </Button>
        </>
      }>
      <p className="text-style-body">
        {works} with this account. {agents === 1 ? 'It stops and waits.' : 'They stop and wait.'}
      </p>
    </Dialog>
  );
}

function useSignOut({ provider }: CompanyAccount, setSignedIn: AccountsStore['setSignedIn']) {
  const { runs } = useRunsStore();
  const [asked, setAsked] = useState<number | null>(null);
  const signOut = () => {
    setAsked(null);
    setSignedIn(provider, false);
  };
  const press = () => {
    const agents = agentsAtWork(runs, provider);
    if (agents === 0) signOut();
    else setAsked(agents);
  };
  const question =
    asked === null ? null : (
      <SignOutDialog name={COMPANY_NAMES[provider]} agents={asked} onClose={() => setAsked(null)} onSignOut={signOut} />
    );
  return { press, question };
}

function CompanyName({ account, state }: { account: CompanyAccount; state: RowState }) {
  const limit = useLimitsStore().limits.find((item) => item.provider === account.provider);
  const isOff = state === 'off';
  return (
    <div className="flex min-w-0 flex-1 items-center gap-3">
      <span className={cx('state-color flex shrink-0', isOff && 'opacity-50')} data-phase={MARKS[state]}>
        <StateMark state={MARKS[state]} />
      </span>
      <div className="min-w-0">
        <h2 className={cx('flex items-center gap-1.5 text-style-subheading', isOff && 'text-text-muted')}>
          <span className={cx('flex', isOff && 'opacity-50')}>
            <ProviderIcon provider={account.provider} />
          </span>
          {COMPANY_NAMES[account.provider]}
        </h2>
        <p className={cx('text-style-caption', isOff ? 'text-text-muted' : 'text-text-secondary')}>
          {stateText(state, account.plan, limit)}
        </p>
      </div>
    </div>
  );
}

function OnSwitch({ account, store, onSwitch }: { account: CompanyAccount; store: AccountsStore; onSwitch: () => void }) {
  const keeperId = useId();
  const isKept = account.on && !canSwitchOff(store.accounts, account.provider);
  return (
    <>
      <Switch
        aria-label={`Use ${COMPANY_NAMES[account.provider]}`}
        aria-describedby={isKept ? keeperId : undefined}
        checked={account.on}
        disabled={isKept}
        onCheckedChange={(on) => {
          onSwitch();
          store.setOn(account.provider, on);
        }}
      />
      {isKept && (
        <p id={keeperId} className="w-full text-right text-style-caption text-text-muted">
          At least one company stays on.
        </p>
      )}
    </>
  );
}

function CompanyRow({ account, store }: { account: CompanyAccount; store: AccountsStore }) {
  const { provider } = account;
  const limit = useLimitsStore().limits.find((item) => item.provider === provider);
  const [signingIn, setSigningIn] = useState(false);
  const { setSignedIn } = store;
  const known = companyState(account, limit);
  const state: RowState = signingIn && known === 'signedOut' ? 'signingIn' : known;
  const signOut = useSignOut(account, setSignedIn);
  const signedIn = useCallback(() => {
    setSigningIn(false);
    setSignedIn(provider, true);
  }, [provider, setSignedIn]);
  const stop = () => setSigningIn(false);
  return (
    <li aria-label={COMPANY_NAMES[provider]} className="space-y-3 px-4 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <CompanyName account={account} state={state} />
        {state === 'works' && <Button onClick={signOut.press}>Sign out</Button>}
        {state === 'signedOut' && <Button onClick={() => setSigningIn(true)}>Sign in</Button>}
        <OnSwitch account={account} store={store} onSwitch={stop} />
      </div>
      {state === 'signingIn' && <SignInSteps provider={provider} onSignedIn={signedIn} onCancel={stop} />}
      {signOut.question}
    </li>
  );
}

export function AccountsPanel() {
  const store = useAccountsStore();
  if (!store) return null;
  return (
    <Panel as="ul" className="divide-y divide-divider">
      {store.accounts.map((account) => (
        <CompanyRow key={account.provider} account={account} store={store} />
      ))}
    </Panel>
  );
}
