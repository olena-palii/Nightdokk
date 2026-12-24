import type { Run } from '@/domain/types';

export function PausedNote({ run }: { run: Run }) {
  if (run.status.state !== 'paused_user') return null;
  return (
    <p role="status" className="text-style-body">
      <span className="font-medium text-heading">Paused by you.</span> Resume continues from the last finished turn, so the agent may repeat
      what it was doing when you paused it.
    </p>
  );
}
