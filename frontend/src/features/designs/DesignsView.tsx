import { useState } from 'react';
import { byNewest, EVERY_DESIGN, matchesDesign, withoutFullGroups } from '@/domain/designs';
import { DesignFilters } from '@/features/design-list/DesignFilters';
import { DesignList } from '@/features/design-list/DesignList';
import { DesignTabs } from '@/features/design-list/DesignTabs';
import type { OpenedPlace } from '@/features/design-versions/DesignVersions';
import { DesignPage } from '@/features/design-page/DesignPage';
import { NewIdeaButton } from '@/features/new-idea/NewIdeaButton';
import { useDesignManager } from '@/features/design-parts/useDesignManager';
import { useDesignsStore } from '@/store/designs';
import { useProjectsStore } from '@/store/projects';
import { BackRow, EmptyState, Input, PageHeader, Panel } from '@/ui';

export interface DesignsViewProps {
  designId: string | null;
  place?: OpenedPlace;
  backLabel: string;
  onBack: () => void;
  onOpen: (designId: string) => void;
}

export function DesignsView({ designId, place, backLabel, onBack, onOpen }: DesignsViewProps) {
  const { designs } = useDesignsStore();
  const managerOf = useDesignManager();
  const { isProjectVisible } = useProjectsStore();
  const [filter, setFilter] = useState(EVERY_DESIGN);

  if (designId !== null) {
    const design = designs.find(({ id }) => id === designId);
    if (design)
      return (
        <DesignPage key={`${design.id} ${JSON.stringify(place)}`} design={design} place={place} backLabel={backLabel} onBack={onBack} />
      );
    return (
      <div className="space-y-4">
        <BackRow destination={backLabel} onBack={onBack} />
        <PageHeader title="Designs" />
        <EmptyState>There is no design {designId}.</EmptyState>
      </div>
    );
  }

  const visible = designs.filter(({ projectId }) => isProjectVisible(projectId));
  const applied = withoutFullGroups(filter, visible);
  const listed = visible.filter((design) => matchesDesign(design, managerOf(design)?.name ?? null, applied)).sort(byNewest);
  return (
    <section aria-label="Designs" className="space-y-4">
      <PageHeader
        title="Designs"
        actions={
          <>
            <NewIdeaButton onCreated={onOpen} />
            <Input
              type="search"
              aria-label="Search designs"
              placeholder="Search by id, title or text…"
              value={filter.query}
              onChange={(event) => setFilter({ ...filter, query: event.target.value })}
              className="w-60 max-w-full min-w-0 shrink"
            />
          </>
        }
      />
      <DesignTabs designs={visible} filter={applied} onChange={(status) => setFilter({ ...filter, status })} />
      <DesignFilters designs={visible} filter={filter} onChange={setFilter} />
      {listed.length > 0 ? (
        <DesignList designs={listed} onOpen={onOpen} />
      ) : (
        <Panel>
          <EmptyState>{visible.length > 0 ? 'No design matches these filters.' : 'No designs in this project yet.'}</EmptyState>
        </Panel>
      )}
    </section>
  );
}
