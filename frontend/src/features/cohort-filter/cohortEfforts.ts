import { effortLabel, effortLevels, type EffortLevel } from '@/domain/effort';
import { runModels } from '@/domain/types';
import type { CohortFilter } from './cohortTypes';

type EffortOption = { value: EffortLevel | 'all'; label: string };

export function cohortEffortOptions(filter: Pick<CohortFilter, 'provider' | 'model'>): EffortOption[] {
  const models =
    filter.model !== 'all'
      ? [runModels[filter.model]]
      : Object.values(runModels).filter((model) => filter.provider === 'all' || model.provider === filter.provider);
  const levels = effortLevels.filter((level) => models.some((model) => (model.efforts as readonly EffortLevel[]).includes(level)));
  return [{ value: 'all', label: 'All efforts' }, ...levels.map((value) => ({ value, label: effortLabel(value) }))];
}

export function withValidEffort(filter: CohortFilter): CohortFilter {
  return cohortEffortOptions(filter).some((option) => option.value === filter.effort) ? filter : { ...filter, effort: 'all' };
}
