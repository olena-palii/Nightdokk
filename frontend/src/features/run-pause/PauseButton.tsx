import { Pause, Play } from 'lucide-react';

import { takesCommands } from '@/domain/sessions';
import type { Run } from '@/domain/types';
import { Button } from '@/ui';
import { useRunsStore } from '@/store/runs';

export function PauseButton({ run }: { run: Run }) {
  const { pauseRun, resumeRun } = useRunsStore();
  if (!takesCommands(run)) return null;
  if (run.status.state === 'running') {
    return (
      <Button size="sm" variant="secondary" onClick={() => pauseRun(run.id)}>
        <Pause aria-hidden="true" className="h-3 w-3" strokeWidth={2} />
        Pause
      </Button>
    );
  }
  if (run.status.state === 'paused_user') {
    return (
      <Button size="sm" variant="primary" onClick={() => resumeRun(run.id)}>
        <Play aria-hidden="true" className="h-3 w-3" strokeWidth={2} />
        Resume
      </Button>
    );
  }
  return null;
}
