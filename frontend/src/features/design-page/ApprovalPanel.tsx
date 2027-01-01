import { approvalRefusal, isClosed, openQuestions, type Design } from '@/domain/designs';
import { changesSinceApproval, changesToApprove, currentVersion, lastApproval } from '@/domain/designText';
import { count, momentLabel } from '@/features/design-parts/labels';
import { useDesignsStore } from '@/store/designs';
import { Button, Panel } from '@/ui';

interface ApprovalPanelProps {
  design: Design;
  onCompare: () => void;
}

function ApprovalRequest({ design, onCompare }: ApprovalPanelProps) {
  const { approveVersion } = useDesignsStore();
  const approved = lastApproval(design) !== null;
  const changes = changesSinceApproval(design);
  const refusal = approvalRefusal(design);
  const waits = !approved || changesToApprove(design).length > 0;
  return (
    <Panel
      as="section"
      aria-label="Approval"
      kind={waits ? 'question' : 'card'}
      padding="md"
      className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <div className="min-w-0 flex-[1_1_18rem] space-y-1">
        <h2 className="text-style-subheading">
          {approved ? `${count(changes.length, 'change')} since your approval` : 'Not approved yet'}
        </h2>
        {approved ? (
          <ul className="space-y-0.5 text-style-body">
            {changes.map(({ number, reason, small }) => (
              <li key={number} className={small ? 'text-text-muted' : undefined}>
                {reason} {small ? <span className="text-style-caption">No approval needed</span> : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-style-body">The work does not wait for you. Approve the text when you have read it.</p>
        )}
        {refusal ? <p className="text-style-body">{refusal}</p> : null}
      </div>
      <div className="flex flex-wrap gap-2">
        {approved ? (
          <Button size="sm" onClick={onCompare}>
            Show changes
          </Button>
        ) : null}
        <Button
          size="sm"
          variant={waits ? 'primary' : 'secondary'}
          disabled={refusal !== null}
          onClick={() => approveVersion(design.id, currentVersion(design))}>
          Approve
        </Button>
      </div>
    </Panel>
  );
}

export function ApprovalPanel(props: ApprovalPanelProps) {
  const { design } = props;
  if (isClosed(design) || design.status === 'idea' || openQuestions(design).length > 0) return null;
  const refusal = approvalRefusal(design);
  const approval = lastApproval(design);
  if (!approval && refusal !== null) return <p className="text-style-caption">Not approved yet. {refusal}</p>;
  if (approval && changesSinceApproval(design).length === 0) {
    return <p className="text-style-caption">You approved this text: {momentLabel(approval.at)}. No changes since then.</p>;
  }
  return <ApprovalRequest {...props} />;
}
