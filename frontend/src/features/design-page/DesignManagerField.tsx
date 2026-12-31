import { useState } from 'react';
import { isClosed, managerOf, type Design } from '@/domain/designs';
import { managersFor, pastDesignLeads } from '@/domain/managerDesigns';
import { ManagerLink } from '@/features/design-parts/ManagerLink';
import { ManagersBefore } from '@/features/design-parts/ManagersBefore';
import { useDesignsStore } from '@/store/designs';
import { useManagersStore } from '@/store/managers';
import { Button, Select } from '@/ui';

const NOBODY = '';

export function DesignManagerField({ design }: { design: Design }) {
  const { changeManager } = useDesignsStore();
  const { managers } = useManagersStore();
  const [changing, setChanging] = useState(false);
  const manager = managerOf(design);
  const choose = (name: string) => {
    changeManager(design.id, name === NOBODY ? null : name);
    setChanging(false);
  };
  return (
    <div role="group" aria-label="Manager of the design" className="space-y-2 text-style-caption">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {manager ? (
          <span className="wrap-anywhere">
            Manager: <ManagerLink name={manager} />
          </span>
        ) : (
          <span>No manager</span>
        )}
        {isClosed(design) ? null : (
          <Button size="sm" variant="ghost" aria-expanded={changing} onClick={() => setChanging(!changing)}>
            {manager ? 'Change manager' : 'Choose a manager'}
          </Button>
        )}
      </div>
      {changing ? (
        <Select
          aria-label="New manager"
          value={manager ?? NOBODY}
          options={[
            { value: NOBODY, label: 'No manager' },
            ...managersFor(design, managers).map(({ name }) => ({ value: name, label: name })),
          ]}
          onChange={choose}
          className="w-64 max-sm:w-full"
        />
      ) : null}
      <ManagersBefore leads={pastDesignLeads([design])} />
    </div>
  );
}
