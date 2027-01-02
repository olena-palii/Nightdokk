import type { Design } from '@/domain/designs';
import { openQuestions, waitsForYou } from '@/domain/designs';
import { changesSinceApproval, changesToApprove, lastApproval } from '@/domain/designText';
import { Badge } from '@/ui';
import { count } from './labels';
import { useDesignFinished } from './useDesignState';

function approvedNote(design: Design): { short: string; full: string } | null {
  const approval = lastApproval(design);
  if (!approval) return null;
  return { short: approval.by ? 'Lead approved' : 'You approved', full: `Approved by ${approval.by ?? 'you'}` };
}

function finishedNote(design: Design) {
  if (!lastApproval(design) || changesToApprove(design).length === 0) return approvedNote(design);
  return { short: 'Earlier approval', full: 'Approved an earlier version' };
}

function approvalNote(design: Design, finished: boolean): { short: string; full: string } | null {
  if (finished) return finishedNote(design);
  const asked = openQuestions(design, finished).length;
  if (asked > 0) {
    const short = count(asked, 'question');
    return { short, full: `${short} for you` };
  }
  if (!lastApproval(design)) return waitsForYou(design, finished) ? { short: 'To approve', full: 'Waits for your approval' } : null;
  const changes = changesSinceApproval(design).length;
  if (changes === 0) return approvedNote(design);
  const short = count(changes, 'change');
  return { short, full: `${short} since ${lastApproval(design)?.by ? 'the approval' : 'your approval'}` };
}

export function ApprovalNote({ design }: { design: Design }) {
  const finished = useDesignFinished()(design);
  const note = approvalNote(design, finished);
  if (!note) return null;
  return (
    <span title={note.full} className="approval-note flex shrink-0">
      <Badge tone={waitsForYou(design, finished) ? 'attention' : 'quiet'}>
        <span aria-hidden>{note.short}</span>
        <span className="sr-only">{note.full}</span>
      </Badge>
    </span>
  );
}
