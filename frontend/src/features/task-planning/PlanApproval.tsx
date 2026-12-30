import { Button, Panel } from '@/ui';

export interface PlanApprovalProps {
  steps: readonly string[];
  onApprove: () => void;
  onRequestChange: () => void;
}

export function PlanApproval({ steps, onApprove, onRequestChange }: PlanApprovalProps) {
  return (
    <Panel kind="question" role="group" aria-label="Plan to approve" className="space-y-3 px-3 py-2.5">
      <ol className="list-decimal space-y-1 pl-5 text-style-body wrap-anywhere">
        {steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="secondary" onClick={onRequestChange}>
          Change plan
        </Button>
        <Button variant="success" onClick={onApprove}>
          Approve plan
        </Button>
      </div>
    </Panel>
  );
}
