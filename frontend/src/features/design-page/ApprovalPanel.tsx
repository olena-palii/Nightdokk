import { approvalRefusal, openQuestions, type Design, isUnfinishedIdea } from '@/domain/designs';
import { changesSinceApproval, changesToApprove, currentVersion, lastApproval } from '@/domain/designText';
import { count, momentLabel } from '@/features/design-parts/labels';
import { useDesignFinished } from '@/features/design-parts/useDesignState';
import { useDesignsStore } from '@/store/designs';
import { Button, Panel } from '@/ui';

interface ApprovalPanelProps {
  design: Design;
  onCompare: () => void;
}

function ApprovalRequest({ design, onCompare }: ApprovalPanelProps) {
  const { approveVersion } = useDesignsStore();
  const approval = lastApproval(design);
  const approved = approval !== null;
  const changes = changesSinceApproval(design);
  const refusal = approvalRefusal(design, false);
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
          {approval ? `${count(changes.length, 'change')} since ${approval.by ? 'the approval' : 'your approval'}` : 'Not approved yet'}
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
          <p className="text-style-body">The design reviewer has checked it. Approve the text when you have read it.</p>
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

interface ApprovedProps {
  approval: NonNullable<ReturnType<typeof lastApproval>>;
  current?: boolean;
  earlier?: boolean;
}

function Approved({ approval, current = false, earlier = false }: ApprovedProps) {
  return (
    <p className="text-style-caption">
      {approval.by ?? 'You'} approved {earlier ? 'an earlier version' : 'this text'}: {momentLabel(approval.at)}.
      {current ? ' No changes since then.' : null}
      {current && approval.by ? ' You can still object: tell the lead, and it makes a task.' : null}
    </p>
  );
}

export function ApprovalPanel(props: ApprovalPanelProps) {
  const { design } = props;
  const finished = useDesignFinished()(design);
  const approval = lastApproval(design);
  if (finished) return approval ? <Approved approval={approval} earlier={changesToApprove(design).length > 0} /> : null;
  if (openQuestions(design, finished).length > 0 || isUnfinishedIdea(design)) return null;
  const refusal = approvalRefusal(design, finished);
  if (!approval && refusal !== null) return <p className="text-style-caption">Not approved yet. {refusal}</p>;
  if (approval && changesSinceApproval(design).length === 0) return <Approved approval={approval} current />;
  return <ApprovalRequest {...props} />;
}
