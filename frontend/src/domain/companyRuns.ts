import { COMPANY_NAMES, companyState, type CompanyAccount } from './companies';
import { runModels, type ProviderId, type ProviderLimit, type Run, type RunModelId } from './types';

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

export interface Companies {
  accounts: readonly CompanyAccount[];
  limits: readonly ProviderLimit[];
}

function takenOver(run: Run, model: RunModelId, now: string): Run {
  const steps = run.steps.map((step) =>
    step.state === 'waiting' || step.state === 'running' ? { ...step, model, modelVersion: null, state: 'running' as const } : step,
  );
  return { ...run, model, modelVersion: null, steps, status: { state: 'running' }, now };
}

function switchedOff(run: Run, name: string, next: RunModelId | undefined, { accounts, limits }: Companies): Run {
  const waits = { ...run, now: `${name} is off. Waits until you switch it on` };
  const provider = next && runModels[next].provider;
  const account = accounts.find((item) => item.provider === provider);
  if (!next || !provider || !account) return waits;
  const limit = limits.find((item) => item.provider === provider);
  const state = companyState(account, limit);
  if (state === 'works') return takenOver(run, next, `${name} is off, so ${runModels[next].name} goes on with the step`);
  const until = limit?.reachedUntil;
  if (state !== 'noLimit' || !until) return waits;
  return { ...run, status: { state: 'paused_limit', resumeAt: until }, now: `${name} is off. ${runModels[next].name} goes on at ${until}` };
}

export function withCompanyReasons(runs: readonly Run[], companies: Companies, fallbackOf: FallbackOf): Run[] {
  return runs.map((run) => {
    const provider = companyOfRun(run);
    const account = companies.accounts.find((item) => item.provider === provider);
    const { state } = run.status;
    const waits = state === 'paused_limit';
    if (!account || !inNightdokk(run) || (!waits && state !== 'running' && state !== 'provisioning')) return run;
    const name = COMPANY_NAMES[provider];
    if (!account.on) return waits ? switchedOff(run, name, fallbackOf(run), companies) : run;
    return account.signedIn ? run : signedOut(run, name);
  });
}
