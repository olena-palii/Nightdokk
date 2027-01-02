import { COMPANY_NAMES, type CompanyAccount } from './companies';
import { runModels, type ProviderId, type Run, type RunModelId } from './types';

export function companyOfRun(run: Run): ProviderId {
  const step = run.steps.find(({ state }) => state === 'running' || state === 'waiting');
  return runModels[step?.model ?? run.model].provider;
}

const inNightdokk = (run: Run) => !run.origin && !run.archived;

export const agentsAtWork = (runs: readonly Run[], provider: ProviderId) =>
  runs.filter(
    (run) => inNightdokk(run) && (run.status.state === 'running' || run.status.state === 'provisioning') && companyOfRun(run) === provider,
  ).length;

export type FallbackOf = (run: Run) => RunModelId | undefined;

const signedOut = (run: Run, name: string): Run => ({
  ...run,
  status: { state: 'waiting_input', reason: 'auth' },
  now: `${name} is signed out. Continues after you sign in`,
});

function switchedOff(run: Run, name: string, next: RunModelId | undefined): Run {
  if (next === undefined) return { ...run, now: `${name} is off. Waits until you switch it on` };
  return { ...run, status: { state: 'running' }, now: `${name} is off, so ${runModels[next].name} goes on with the step` };
}

export function withCompanyReasons(runs: readonly Run[], accounts: readonly CompanyAccount[], fallbackOf: FallbackOf): Run[] {
  const accountOf = (provider: ProviderId) => accounts.find((account) => account.provider === provider);
  const usable = (model: RunModelId | undefined) => {
    const account = model && accountOf(runModels[model].provider);
    return account && account.on && account.signedIn ? model : undefined;
  };
  return runs.map((run) => {
    const provider = companyOfRun(run);
    const account = accountOf(provider);
    const { state } = run.status;
    const waits = state === 'paused_limit';
    if (!account || !inNightdokk(run) || (!waits && state !== 'running' && state !== 'provisioning')) return run;
    const name = COMPANY_NAMES[provider];
    if (!account.on) return waits ? switchedOff(run, name, usable(fallbackOf(run))) : run;
    return account.signedIn ? run : signedOut(run, name);
  });
}
