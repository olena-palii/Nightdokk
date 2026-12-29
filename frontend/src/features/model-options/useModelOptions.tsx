import { runModelIds, runModels, type RunModelId } from '@/domain/types';
import { ProviderIcon } from '@/features/ai-limits/ProviderLabel';
import { useProfilesStore } from '@/store/profiles';
import type { SelectOption } from '@/ui';

export function useModelOptions(): readonly SelectOption<RunModelId>[] {
  const { modelVersions } = useProfilesStore();
  return runModelIds.map((id) => ({
    value: id,
    label: runModels[id].name,
    tag: modelVersions[id],
    icon: <ProviderIcon provider={runModels[id].provider} />,
  }));
}
