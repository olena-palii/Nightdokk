import { COMPANY_NAMES, companyState, type CompanyAccount, type CompanyState } from './companies';
import { fallbackModels, minutesUntil, nearestEffort, resolveModel, type ModelBlock, type ModelSettings } from './models';
import { runModels, type ProviderId, type ProviderLimit, type Run, type RunModelId, type RunStep } from './types';

const isCurrent = ({ state }: RunStep) => state === 'running' || state === 'waiting';

export function companyOfRun(run: Run): ProviderId {
  return runModels[run.steps.find(isCurrent)?.model ?? run.model].provider;
}

const inNightdokk = (run: Run) => !run.origin && !run.archived;

const canBeMoved = (run: Run) => inNightdokk(run) && run.category !== 'blind_test';

export const agentsAtWork = (runs: readonly Run[], provider: ProviderId) =>
  runs.filter(
    (run) => inNightdokk(run) && (run.status.state === 'running' || run.status.state === 'provisioning') && companyOfRun(run) === provider,
  ).length;

export interface Companies {
  accounts: readonly CompanyAccount[];
  limits: readonly ProviderLimit[];
}

export interface ModelRules {
  models: ModelSettings;
  waitMin: number;
}

export function withDefaultModels(runs: readonly Run[], { models }: Pick<ModelRules, 'models'>): Run[] {
  return runs.map((run) => {
    if (!canBeMoved(run) || !run.steps.some((step) => step.onDefault && step.state === 'pending')) return run;
    const now = resolveModel('default', models, 'runs', run.projectId);
    const steps = run.steps.map((step) =>
      step.onDefault && step.state === 'pending'
        ? { ...step, model: now, modelVersion: null, effort: nearestEffort(step.effort, runModels[now].efforts) }
        : step,
    );
    const started = run.steps.some((step) => step.state !== 'pending');
    return { ...run, steps, ...(!started && steps[0]?.onDefault ? { model: now, effort: steps[0].effort } : {}) };
  });
}

interface Standing {
  state: CompanyState;
  name: string;
  until: string | undefined;
  minutes: number;
}

function standingOf(model: RunModelId, { accounts, limits }: Companies): Standing {
  const { provider } = runModels[model];
  const account = accounts.find((item) => item.provider === provider);
  const limit = limits.find((item) => item.provider === provider);
  const resets = limit?.reachedResetsIn;
  return {
    state: account ? companyState(account, limit) : 'works',
    name: COMPANY_NAMES[provider],
    until: limit?.reachedUntil,
    minutes: (resets === undefined ? undefined : minutesUntil(resets)) ?? Number.POSITIVE_INFINITY,
  };
}

const signedOut = (run: Run, name: string): Run => ({
  ...run,
  status: { state: 'waiting_input', reason: 'auth' },
  now: `${name} is signed out. Continues after you sign in`,
});

function wantedBy(run: Run) {
  const step = run.steps.find(isCurrent);
  const model = step?.model ?? run.model;
  return { model, choice: step?.onDefault ? ('default' as const) : model };
}

interface TakeOver {
  from: RunModelId;
  to: RunModelId;
  why: 'off' | 'limit';
}

function takenOver(run: Run, { from, to, why }: TakeOver, now: string): Run {
  const { efforts } = runModels[to];
  const moved = ({ fallbackFor, ...step }: RunStep): RunStep => {
    delete step.fallbackWhy;
    return {
      ...step,
      model: to,
      modelVersion: null,
      effort: nearestEffort(step.effort, efforts),
      state: 'running',
      ...(to !== fallbackFor && { fallbackFor: fallbackFor ?? from, fallbackWhy: why }),
    };
  };
  const steps = run.steps.map((step) => (isCurrent(step) ? moved(step) : step));
  const effort = nearestEffort(run.effort, efforts);
  return { ...run, model: to, modelVersion: null, effort, steps, status: { state: 'running' }, now };
}

const takeOverText = (from: Standing, to: RunModelId) => {
  const name = runModels[to].name;
  if (from.state === 'off') return `${from.name} is off, so ${name} goes on with the step`;
  return `${from.name} has no limit left${from.until ? ` until ${from.until}` : ''}, so ${name} goes on with the step`;
};

const pausedUntil = (run: Run, resumeAt: string, now: string): Run => ({ ...run, status: { state: 'paused_limit', resumeAt }, now });

function waitingFor(run: Run, from: Standing, candidates: readonly RunModelId[], companies: Companies): Run {
  const first = candidates
    .map((candidate) => ({ candidate, standing: standingOf(candidate, companies) }))
    .filter(({ standing }) => standing.state === 'noLimit' && standing.until !== undefined)
    .sort((a, b) => a.standing.minutes - b.standing.minutes)[0];
  const off = from.state === 'off';
  if (!first?.standing.until) {
    return off ? { ...run, now: `${from.name} is off. Waits until you switch it on` } : run;
  }
  const { until } = first.standing;
  const why = off ? `${from.name} is off.` : `${from.name} has no limit left.`;
  return pausedUntil(run, until, `${why} ${runModels[first.candidate].name} goes on at ${until}`);
}

function cannotWork(run: Run, from: Standing, { models, waitMin }: ModelRules, companies: Companies): Run {
  if (from.state === 'noLimit' && from.minutes <= waitMin) return run;
  const { model, choice } = wantedBy(run);
  const others = fallbackModels(choice, models, 'runs', run.projectId);
  const next = others.find((candidate) => standingOf(candidate, companies).state === 'works');
  if (next) return takenOver(run, { from: model, to: next, why: from.state === 'off' ? 'off' : 'limit' }, takeOverText(from, next));
  return waitingFor(run, from, [model, ...others], companies);
}

function isStopped(run: Run, from: Standing): boolean {
  const { state } = run.status;
  if (from.state === 'off') return state === 'paused_limit';
  return from.state === 'noLimit' && (state === 'paused_limit' || state === 'running' || state === 'provisioning');
}

export function withCompanyReasons(runs: readonly Run[], companies: Companies, rules: ModelRules): Run[] {
  return runs.map((run) => {
    const { state } = run.status;
    if (!inNightdokk(run) || (state !== 'paused_limit' && state !== 'running' && state !== 'provisioning')) return run;
    const from = standingOf(wantedBy(run).model, companies);
    if (from.state === 'signedOut') return signedOut(run, from.name);
    return canBeMoved(run) && isStopped(run, from) ? cannotWork(run, from, rules, companies) : run;
  });
}

export interface StandIn {
  model: RunModelId;
  insteadOf: RunModelId;
  why: 'off' | 'limit';
}

export function standInFor(
  { block, projectId }: { block: ModelBlock; projectId?: string | undefined },
  companies: Companies,
  { models, waitMin }: ModelRules,
): StandIn | null {
  const insteadOf = resolveModel('default', models, block, projectId);
  const from = standingOf(insteadOf, companies);
  if (from.state !== 'off' && (from.state !== 'noLimit' || from.minutes <= waitMin)) return null;
  const others = fallbackModels('default', models, block, projectId);
  const model = others.find((candidate) => standingOf(candidate, companies).state === 'works');
  return model ? { model, insteadOf, why: from.state === 'off' ? 'off' : 'limit' } : null;
}

export function runsWaitingForALimit(runs: readonly Run[], companies: Companies, rules: ModelRules): Run[] {
  return runs.filter((run) => {
    if (!canBeMoved(run) || run.status.state !== 'paused_limit') return false;
    const { model, choice } = wantedBy(run);
    const from = standingOf(model, companies);
    if (from.state !== 'noLimit' || from.minutes <= rules.waitMin) return false;
    const others = fallbackModels(choice, rules.models, 'runs', run.projectId).map((candidate) => standingOf(candidate, companies));
    return !others.some(({ state, minutes }) => state === 'works' || (state === 'noLimit' && minutes <= rules.waitMin));
  });
}
