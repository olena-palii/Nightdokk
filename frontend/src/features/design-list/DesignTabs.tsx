import { ANY, designStatuses, matchesDesign, type Design, type DesignFilter } from '@/domain/designs';
import { STATUS_LABELS } from '@/features/design-parts/labels';
import { useDesignManager } from '@/features/design-parts/useDesignManager';
import { Tabs } from '@/ui';

interface DesignTabsProps {
  designs: readonly Design[];
  filter: DesignFilter;
  onChange: (status: DesignFilter['status']) => void;
}

export function DesignTabs({ designs, filter, onChange }: DesignTabsProps) {
  const managerOf = useDesignManager();
  const tabs = ([ANY, ...designStatuses] as const).map((id) => ({
    id,
    label: id === ANY ? 'All' : STATUS_LABELS[id],
    count: designs.filter((design) => matchesDesign(design, managerOf(design)?.name ?? null, { ...filter, status: id })).length,
  }));
  return (
    <div className="@container">
      <Tabs label="Design status" tabs={tabs} value={filter.status} onChange={onChange} />
    </div>
  );
}
