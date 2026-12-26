import { useRef, useState } from 'react';
import type { RunDetail, RunStep } from '@/domain/runDetails';
import { useRunDetailsStore } from '@/store/runDetails';
import { Button, Panel } from '@/ui';

export function StepApproval({ run, steps }: { run: RunDetail; steps: readonly RunStep[] }) {
  const { approve } = useRunDetailsStore();
  const [sent, setSent] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const latest = useRef<string | null>(null);
  const { approval } = run;
  if (approval === null && failure === null) return null;

  const send = async (sessionId: string) => {
    latest.current = sessionId;
    setSent(sessionId);
    setFailure(null);
    try {
      await approve(run.id, sessionId);
    } catch (error) {
      if (latest.current !== sessionId) return;
      setFailure(error instanceof Error ? error.message : 'No answer from Nightdokk.');
      setSent(null);
    }
  };
  const waiting = steps.find((step) => step.id === approval?.session_id)?.step_id ?? run.current_step_id;

  return (
    <section aria-label="Approval" className="space-y-2">
      {approval === null ? null : (
        <Panel kind="question" padding="md" className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="min-w-0 text-style-heading [overflow-wrap:anywhere]">
            {waiting === null ? 'A step' : `Step ${waiting}`} waits for your approval
          </h2>
          <Button variant="success" disabled={sent === approval.session_id} onClick={() => void send(approval.session_id)}>
            Approve step
          </Button>
        </Panel>
      )}
      {failure === null ? null : (
        <p role="alert" className="text-style-label text-danger-text">
          Approving failed: {failure}
        </p>
      )}
    </section>
  );
}
