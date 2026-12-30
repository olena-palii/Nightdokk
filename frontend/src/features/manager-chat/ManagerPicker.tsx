import { Plus } from 'lucide-react';
import { useState } from 'react';
import type { Manager } from '@/domain/managers';
import { NewManagerDialog } from '@/features/new-manager/NewManagerDialog';
import { useManagersStore } from '@/store/managers';
import { useProjectsStore } from '@/store/projects';
import { Portrait, Select } from '@/ui';

const NEW = 'new-manager';

export function ManagerPicker() {
  const { managers, chosen, chooseManager } = useManagersStore();
  const { projects } = useProjectsStore();
  const [creating, setCreating] = useState(false);
  const noteOf = ({ profile, projectId }: Manager) => {
    const project = projects.find(({ id }) => id === projectId);
    return `${profile} · ${project?.name ?? 'All projects'}`;
  };
  const listed = managers.filter((item) => !item.archivedOn);
  return (
    <>
      <Select
        aria-label="Manager to talk to"
        variant="quiet"
        className="max-w-full min-w-0"
        value={chosen.id}
        options={[
          ...listed.map((item) => ({
            value: item.id,
            label: item.name,
            note: noteOf(item),
            icon: <Portrait emoji={item.emoji} />,
          })),
          { value: NEW, label: 'New manager', icon: <Plus size={16} aria-hidden className="mx-2.5 shrink-0" /> },
        ]}
        onChange={(id) => (id === NEW ? setCreating(true) : chooseManager(id))}
      />
      {creating ? <NewManagerDialog onClose={() => setCreating(false)} onCreated={() => setCreating(false)} /> : null}
    </>
  );
}
