import { useId, useState } from 'react';

import { Button, Dialog, Input, Select } from '@/ui';
import { useProjectsStore } from '@/store/projects';
import { useNotesStore } from '@/store/notes';

const NO_PROJECT = '';

export interface NewNoteDialogProps {
  onClose: () => void;
  onCreated: (noteId: string) => void;
}

export function NewNoteDialog({ onClose, onCreated }: NewNoteDialogProps) {
  const { projects, isProjectVisible } = useProjectsStore();
  const { addNote } = useNotesStore();
  const visibleProjects = projects.filter((project) => isProjectVisible(project.id));
  const [title, setTitle] = useState('');
  const [projectId, setProjectId] = useState(visibleProjects.length === 1 ? (visibleProjects[0]?.id ?? NO_PROJECT) : NO_PROJECT);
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
          onCreated(addNote({ title: trimmed, projectId: projectId || null }));
          onClose();
        }}>
        <label className="flex flex-col gap-1.5">
          <span className="text-style-label">Title</span>
          <Input autoFocus value={title} onChange={(event) => setTitle(event.target.value)} />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-style-label">Project</span>
          <Select
            value={projectId}
            onChange={setProjectId}
            options={[
              { value: NO_PROJECT, label: 'No project' },
              ...visibleProjects.map((project) => ({ value: project.id, label: project.name })),
            ]}
          />
        </label>
        <p className="text-style-caption">After you create the note, you can open it in Obsidian to write it.</p>
      </form>
    </Dialog>
  );
}
