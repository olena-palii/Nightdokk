import { useState, type SubmitEvent } from 'react';
import { splitTags } from '@/domain/orchestratorRuns';
import { Button, Dialog, Input, TextArea } from '@/ui';

const MAX_TASK = 20_000;

export interface StartRunDialogProps {
  open: boolean;
  onClose: () => void;
  onStart: (task: string, tags: readonly string[]) => Promise<void>;
}

export function StartRunDialog({ open, onClose, onStart }: StartRunDialogProps) {
  const [task, setTask] = useState('');
  const [tags, setTags] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const close = () => {
    setError(null);
    onClose();
  };

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    const text = task.trim();
    if (starting || text === '') return;
    setStarting(true);
    setError(null);
    onStart(text, splitTags(tags)).then(
      () => {
        setStarting(false);
        setTask('');
        setTags('');
        close();
      },
      (failure: unknown) => {
        setStarting(false);
        setError(failure instanceof Error ? failure.message : 'The run could not be started.');
      },
    );
  };

  return (
    <Dialog open={open} title="Start a run" onClose={starting ? () => undefined : close}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-style-label">
          Task
          <TextArea
            rows={6}
            required
            maxLength={MAX_TASK}
            readOnly={starting}
            value={task}
            onChange={(event) => setTask(event.target.value)}
            placeholder="Describe what the agents should do, in your own words"
          />
        </label>
        <label className="flex flex-col gap-1 text-style-label">
          Tags
          <Input
            readOnly={starting}
            value={tags}
            onChange={(event) => setTags(event.target.value)}
            placeholder="Optional, separated by commas"
          />
        </label>
        {error === null ? null : (
          <p role="alert" className="text-style-body text-danger-text">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button disabled={starting} onClick={close}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" disabled={starting || task.trim() === ''}>
            {starting ? 'Starting…' : 'Start run'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
