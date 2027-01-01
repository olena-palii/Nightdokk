import { Plus } from 'lucide-react';
import { useState } from 'react';
import type { Manager } from '@/domain/managers';
import { EmojiPicker } from '@/features/emoji-picker/EmojiPicker';
import { NewManagerDialog } from '@/features/new-manager/NewManagerDialog';
import { useManagersStore } from '@/store/managers';
import { useProjectsStore } from '@/store/projects';
import { Portrait, Select } from '@/ui';

const NEW = 'new-manager';

export function ManagerPicker() {
  const { managers, leads, chosen, chooseManager, changeEmoji } = useManagersStore();
  const { projects } = useProjectsStore();
  const [creating, setCreating] = useState(false);
  const noteOf = ({ lead, profile, projectId }: Manager) => {
    if (lead) return 'Project lead';
    const project = projects.find(({ id }) => id === projectId);
    return `${profile} · ${project?.name ?? 'All projects'}`;
  };
  const listed = [...leads, ...managers.filter((item) => !item.archivedOn)];
  return (
    <>
      <EmojiPicker
        key={chosen.id}
        label={`Change the emoji of ${chosen.name}`}
        value={chosen.emoji}
        onChange={(emoji) => changeEmoji(chosen.id, emoji)}
      />
      <Select
        aria-label="Manager to talk to"
        variant="quiet"
        iconInListOnly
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
