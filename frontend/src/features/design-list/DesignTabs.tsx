import { ANY, designStates, matchesDesign, type Design, type DesignFilter } from '@/domain/designs';
import { STATE_LABELS } from '@/features/design-parts/labels';
import { useDesignFinished } from '@/features/design-parts/useDesignState';
import { useDesignManager } from '@/features/design-parts/useDesignManager';
import { Tabs } from '@/ui';

interface DesignTabsProps {
  designs: readonly Design[];
  filter: DesignFilter;
  onChange: (state: DesignFilter['state']) => void;
}

export function DesignTabs({ designs, filter, onChange }: DesignTabsProps) {
  const managerOf = useDesignManager();
  const finished = useDesignFinished();
  const tabs = ([ANY, ...designStates] as const).map((id) => ({
    id,
    label: id === ANY ? 'All' : STATE_LABELS[id],
    count: designs.filter((design) =>
      matchesDesign(design, { leader: managerOf(design)?.name ?? null, finished: finished(design) }, { ...filter, state: id }),
    ).length,
  }));
  return (
    <div className="@container">
      <Tabs label="Design state" tabs={tabs} value={filter.state} onChange={onChange} />
    </div>
  );
}
