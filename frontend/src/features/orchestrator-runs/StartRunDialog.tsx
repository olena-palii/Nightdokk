import { useState } from 'react';
import { TaskField } from '@/features/new-run/TaskField';
import { useSending } from '@/features/sending/useSending';
import { useOrchestratorRunsStore } from '@/store/orchestratorRuns';
import { Button, Dialog, DialogActions } from '@/ui';

export interface StartRunDialogProps {
  open: boolean;
  onStarted: (runId: string) => void;
  onClose: () => void;
}

function StartRunForm({ onStarted, onClose }: Omit<StartRunDialogProps, 'open'>) {
  const { start } = useOrchestratorRunsStore();
  const [task, setTask] = useState('');
  const { sending, problem, send } = useSending('new run');
  const ready = task.trim() !== '' && !sending;
  const submit = () => {
    if (ready) void send(async () => onStarted(await start(task, [])));
  };
  return (
    <form
      className="@container space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}>
      <TaskField
        placeholder="Describe the task."
        value={task}
        onChange={setTask}
        onSubmit={submit}
        problem={problem && `The run was not started: ${problem}`}
      />
      <p className="text-style-caption text-text-muted">
        The run works on the Nightdokk repository in its own container, and waits for your approval when its work is done.
      </p>
      <DialogActions>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" disabled={!ready}>
          Start orchestrator
        </Button>
      </DialogActions>
    </form>
  );
}

export function StartRunDialog({ open, onStarted, onClose }: StartRunDialogProps) {
  return (
    <Dialog open={open} title="Create new" onClose={onClose} className="max-w-2xl">
      <StartRunForm onStarted={onStarted} onClose={onClose} />
    </Dialog>
  );
}
