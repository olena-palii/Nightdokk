import { useEffect, useRef } from 'react';
import { StartFailed } from '@/domain/startFailed';
import { TaskField } from '@/features/new-run/TaskField';
import { useSending } from '@/features/sending/useSending';
import { useUnsentText } from '@/features/unsent-text/useUnsentText';
import { useOrchestratorRunsStore } from '@/store/orchestratorRuns';
import { Button, Dialog, DialogActions } from '@/ui';

export interface StartRunDialogProps {
  open: boolean;
  onStarted: (runId: string) => void;
  onClose: () => void;
}

function useOpening(open: boolean) {
  const opening = useRef(0);
  useEffect(
    () => () => {
      opening.current += 1;
    },
    [open],
  );
  return opening;
}

function useStart(open: boolean, onStarted: (runId: string) => void) {
  const { start } = useOrchestratorRunsStore();
  const { text: task, write, forget, takeKey, dropKey } = useUnsentText('new-run');
  const { sending, problem, send } = useSending('new run');
  const opening = useOpening(open);
  const ready = task.trim() !== '' && !sending;
  const submit = () => {
    if (!ready) return;
    const startedIn = opening.current;
    void send(async () => {
      const key = takeKey();
      const runId = await start(task, [], key).catch((error: unknown) => {
        if (error instanceof StartFailed) dropKey(key);
        throw error;
      });
      forget(task);
      if (opening.current === startedIn) onStarted(runId);
    });
  };
  return { task, write, problem, ready, submit };
}

function StartRunForm({ task, write, problem, ready, submit, onClose }: ReturnType<typeof useStart> & { onClose: () => void }) {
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
        onChange={write}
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
  const form = useStart(open, onStarted);
  return (
    <Dialog open={open} title="Create new" onClose={onClose} className="max-w-2xl">
      <StartRunForm {...form} onClose={onClose} />
    </Dialog>
  );
}
