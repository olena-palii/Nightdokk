import { COMPANY_NAMES } from '@/domain/companies';
import { standInFor } from '@/domain/companyRuns';
import { resolveModel, type ModelBlock } from '@/domain/models';
import { runModels } from '@/domain/types';
import { useAccountsStore } from '@/store/accounts';
import { useLimitsStore } from '@/store/limits';
import { useModelsStore } from '@/store/models';

export function useWorkingModel(block: ModelBlock, projectId: string | undefined) {
  const accounts = useAccountsStore()?.accounts ?? [];
  const { limits, runLimits } = useLimitsStore();
  const { settings } = useModelsStore();
  const stand = standInFor({ block, projectId }, { accounts, limits }, { models: settings, waitMin: runLimits.fallbackWaitMin });
  if (!stand) return { model: resolveModel('default', settings, block, projectId), note: null };
  const { name, provider } = runModels[stand.model];
  const first = runModels[stand.insteadOf];
  const why = stand.why === 'off' ? 'is off' : 'has no limit left';
  const fresh = first.provider === provider ? '' : ' A new conversation starts in this chat.';
  return {
    model: stand.model,
    note: `${name} works instead of ${first.name}, because ${COMPANY_NAMES[first.provider]} ${why}.${fresh}`,
  };
}
