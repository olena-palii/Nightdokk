import { useId, useState } from 'react';

import { Button, Dialog, Input } from '@/ui';
import { useNotesStore } from '@/store/notes';

export interface NewNoteDialogProps {
  onClose: () => void;
  onCreated: (noteId: string) => void;
}

export function NewNoteDialog({ onClose, onCreated }: NewNoteDialogProps) {
  const { addNote } = useNotesStore();
  const [title, setTitle] = useState('');
  const formId = useId();
  const trimmed = title.trim();

  return (
    <Dialog
      open
      title="New note"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" form={formId} variant="primary" disabled={!trimmed}>
            Create note
          </Button>
        </>
      }>
      <form
        id={formId}
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!trimmed) return;
          onCreated(addNote({ title: trimmed }));
          onClose();
        }}>
        <label className="flex flex-col gap-1.5">
          <span className="text-style-label">Title</span>
          <Input autoFocus value={title} onChange={(event) => setTitle(event.target.value)} />
        </label>
        <p className="text-style-caption">After you create the note, you can open it in Obsidian to write it.</p>
      </form>
    </Dialog>
  );
}
