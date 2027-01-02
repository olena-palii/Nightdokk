import { COMPANY_NAMES } from '@/domain/companies';
import { companyOfRun, runsWaitingForALimit } from '@/domain/companyRuns';
import { RecordLink } from '@/features/linked-text/RecordLink';
import { useAccountsStore } from '@/store/accounts';
import { useLimitsStore } from '@/store/limits';
import { useModelsStore } from '@/store/models';
import { useRunsStore } from '@/store/runs';
import { TroubleNote } from '@/ui';

export function WaitingRunsNote() {
  const accounts = useAccountsStore()?.accounts ?? [];
  const { limits, runLimits } = useLimitsStore();
  const { settings } = useModelsStore();
  const { runs } = useRunsStore();
  const waiting = runsWaitingForALimit(runs, { accounts, limits }, { models: settings, waitMin: runLimits.fallbackWaitMin });
  const companies = [...new Set(waiting.map(companyOfRun))];
  return companies.map((provider) => {
    const stuck = waiting.filter((run) => companyOfRun(run) === provider);
    const until = limits.find((limit) => limit.provider === provider)?.reachedUntil;
    const count = stuck.length === 1 ? '1 run waits' : `${String(stuck.length)} runs wait`;
    return (
      <div key={provider} className="flex flex-wrap items-center gap-2">
        <TroubleNote tone="attention">
          {COMPANY_NAMES[provider]} has no limit left{until ? ` until ${until}` : ''}. {count}
        </TroubleNote>
        <RecordLink to={{ page: 'settings', section: 'models' }}>Add a fallback</RecordLink>
      </div>
    );
  });
}
