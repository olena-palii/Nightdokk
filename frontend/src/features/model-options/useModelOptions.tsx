import { runModelIds, runModels, type RunModelId } from '@/domain/types';
import { ProviderIcon } from '@/features/ai-limits/ProviderLabel';
import { useIsOff } from '@/store/accounts';
import { useProfilesStore } from '@/store/profiles';
import type { SelectOption } from '@/ui';

export function useModelOptions(): readonly SelectOption<RunModelId>[] {
  const { modelVersions } = useProfilesStore();
  const isOff = useIsOff();
  return runModelIds.map((id) => ({
    value: id,
    label: runModels[id].name,
    tag: isOff(runModels[id].provider) ? 'Off' : modelVersions[id],
    icon: <ProviderIcon provider={runModels[id].provider} />,
  }));
}
