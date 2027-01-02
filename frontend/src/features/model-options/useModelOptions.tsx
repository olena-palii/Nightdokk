import { resolveModel, type ModelBlock, type ModelChoice } from '@/domain/models';
import { modelName, runModelIds, runModels, type RunModelId } from '@/domain/types';
import { ProviderIcon } from '@/features/ai-limits/ProviderLabel';
import { useIsOff } from '@/store/accounts';
import { useModelsStore } from '@/store/models';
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

export function useModelChoices(block: ModelBlock = 'runs', projectId?: string) {
  const { settings } = useModelsStore();
  const options = useModelOptions();
  const resolve = (choice: ModelChoice) => resolveModel(choice, settings, block, projectId);
  const label = (choice: ModelChoice, versions: Readonly<Partial<Record<RunModelId, string>>> = {}) =>
    choice === 'default' ? `Default (${runModels[resolve(choice)].name})` : modelName(choice, versions[choice]);
  const choices: readonly SelectOption<ModelChoice>[] = [{ value: 'default', label: label('default') }, ...options];
  return { resolve, label, choices };
}
