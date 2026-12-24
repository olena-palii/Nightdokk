import { useState } from 'react';
import { Button } from '@/ui';
import { NewNoteDialog } from './NewNoteDialog';
import { ObsidianLink } from './ObsidianLink';

export interface VaultActionsProps {
  onCreated: (noteId: string) => void;
}

export function VaultActions({ onCreated }: VaultActionsProps) {
  const [creating, setCreating] = useState(false);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <ObsidianLink>Open vault in Obsidian</ObsidianLink>
      <Button variant="primary" aria-haspopup="dialog" onClick={() => setCreating(true)}>
        New note
      </Button>
      {creating ? <NewNoteDialog onClose={() => setCreating(false)} onCreated={onCreated} /> : null}
    </div>
  );
}
