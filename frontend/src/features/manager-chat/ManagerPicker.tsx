import { Plus } from 'lucide-react';
import { useState } from 'react';
import type { Manager } from '@/domain/managers';
import { EmojiPicker } from '@/features/emoji-picker/EmojiPicker';
import { NewManagerDialog } from '@/features/new-manager/NewManagerDialog';
import { useManagersStore } from '@/store/managers';
import { useProjectsStore } from '@/store/projects';
import { Portrait, Select } from '@/ui';

const NEW = 'new-manager';

export interface LeadChoice {
  lead: Manager;
  chooseLead: (id: string) => void;
}

export function ManagerPicker({ leadChoice }: { leadChoice?: LeadChoice }) {
  const { managers, leads, chosen: kept, chooseManager, changeEmoji } = useManagersStore();
  const chosen = leadChoice?.lead ?? kept;
  const choose = leadChoice?.chooseLead ?? chooseManager;
  const { projects } = useProjectsStore();
  const [creating, setCreating] = useState(false);
  const noteOf = ({ lead, profile, projectId }: Manager) => {
    if (lead) return 'Project lead';
    const project = projects.find(({ id }) => id === projectId);
    return `${profile} · ${project?.name ?? 'All projects'}`;
  };
  const others = leadChoice ? [] : managers.filter((item) => !item.archivedOn);
  const listed = [...leads, ...others];
  const create = { value: NEW, label: 'New manager', icon: <Plus size={16} aria-hidden className="mx-2.5 shrink-0" /> };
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
          ...(leadChoice ? [] : [create]),
        ]}
        onChange={(id) => (id === NEW ? setCreating(true) : choose(id))}
      />
      {creating ? <NewManagerDialog onClose={() => setCreating(false)} onCreated={() => setCreating(false)} /> : null}
    </>
  );
}
