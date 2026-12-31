import { managerOptions, tagChoices, type Design, type DesignFilter } from '@/domain/designs';
import { useDesignManager } from '@/features/design-parts/useDesignManager';
import { MultiSelect, Select } from '@/ui';

interface DesignFiltersProps {
  designs: readonly Design[];
  filter: DesignFilter;
  onChange: (filter: DesignFilter) => void;
}

export function DesignFilters({ designs, filter, onChange }: DesignFiltersProps) {
  const managerOf = useDesignManager();
  const leaders = designs.map((design) => managerOf(design)?.name ?? null);
  const choices = (group: 'areas' | 'features') => tagChoices(designs, group, filter).map((tag) => ({ value: tag, label: tag }));
  return (
    <div role="group" aria-label="Filters" className="flex flex-wrap items-center gap-2">
      <Select
        aria-label="Manager"
        value={filter.manager}
        options={managerOptions(leaders, filter.manager)}
        onChange={(manager) => onChange({ ...filter, manager })}
        className="w-48 max-sm:w-full"
      />
      <MultiSelect
        aria-label="Area"
        anyLabel="Any area"
        values={filter.areas}
        options={choices('areas')}
        onChange={(areas) => onChange({ ...filter, areas })}
        className="w-40 max-sm:w-auto max-sm:flex-1"
      />
      <MultiSelect
        aria-label="Feature"
        anyLabel="Any feature"
        values={filter.features}
        options={choices('features')}
        onChange={(features) => onChange({ ...filter, features })}
        className="w-44 max-sm:w-auto max-sm:flex-1"
      />
    </div>
  );
}
