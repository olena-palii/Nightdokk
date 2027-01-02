import { useId, useState } from 'react';
import { projectOption } from '@/features/projects/projectOption';
import { useBoardsStore } from '@/store/boards';
import { useDesignsStore } from '@/store/designs';
import { useProjectsStore } from '@/store/projects';
import { AutoGrowTextArea, Button, Dialog, Input, Select } from '@/ui';

interface NewIdeaDialogProps {
  onClose: () => void;
  onCreated: (id: string) => void;
}

export function NewIdeaDialog({ onClose, onCreated }: NewIdeaDialogProps) {
  const { createIdea } = useDesignsStore();
  const { addIdeaStory } = useBoardsStore();
  const { projects, selectedProjectIds } = useProjectsStore();
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [projectId, setProjectId] = useState(selectedProjectIds[0] ?? '');
  const id = useId();
  const ready = title.trim() !== '' && projectId !== '';
  return (
    <Dialog open title="New idea" onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (ready) onCreated(createIdea({ title, text, projectId, storyId: addIdeaStory(projectId, title) }));
        }}>
        <div className="space-y-1">
          <label htmlFor={`${id}-title`} className="block text-style-label">
            Title
          </label>
          <Input
            id={`${id}-title`}
            placeholder="For example, Quiet hours at night"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            className="w-full"
          />
        </div>
        <div className="space-y-1">
          <label htmlFor={`${id}-text`} className="block text-style-label">
            A few lines
          </label>
          <AutoGrowTextArea id={`${id}-text`} rows={3} value={text} onChange={(event) => setText(event.target.value)} />
        </div>
        <Select aria-label="Project" value={projectId} options={projects.map(projectOption)} onChange={setProjectId} className="w-full" />
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button size="sm" variant="primary" type="submit" disabled={!ready}>
            Create idea
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
