import type { Design } from '@/domain/designs';
import { isClosed, waitsForYou } from '@/domain/designs';
import { changesSinceApproval, lastApproval } from '@/domain/designText';
import { Badge } from '@/ui';
import { count } from './labels';

function approvalNote(design: Design): { short: string; full: string } | null {
  if (isClosed(design)) return null;
  if (!lastApproval(design)) return waitsForYou(design) ? { short: 'To approve', full: 'Waits for your approval' } : null;
  const changes = changesSinceApproval(design).length;
  const short = count(changes, 'change');
  return changes === 0 ? null : { short, full: `${short} since your approval` };
}

export function ApprovalNote({ design }: { design: Design }) {
  const note = approvalNote(design);
  if (!note) return null;
  return (
    <span title={note.full} className="approval-note flex shrink-0">
      <Badge tone={waitsForYou(design) ? 'attention' : 'quiet'}>
        <span aria-hidden>{note.short}</span>
        <span className="sr-only">{note.full}</span>
      </Badge>
    </span>
  );
}
