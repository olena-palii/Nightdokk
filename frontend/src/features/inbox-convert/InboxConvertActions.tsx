import { inboxTargets, type InboxItem, type InboxTarget } from '@/domain/types';
import { inboxTitle } from '@/domain/inbox';
import { Button } from '@/ui';
import { useInboxStore } from '@/store/inbox';

const TARGETS: Record<InboxTarget, { label: string; phrase: string }> = {
  task: { label: 'Task', phrase: 'a task' },
  note: { label: 'Note', phrase: 'a note' },
  issue: { label: 'Issue', phrase: 'an issue' },
  idea: { label: 'Design idea', phrase: 'a design idea' },
};

export function InboxConvertActions({ item }: { item: InboxItem }) {
  const { convertInboxItem } = useInboxStore();
  return (
    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-3">
      <span aria-hidden="true" className="text-style-caption">
        Turn into
      </span>
      {inboxTargets.map((target) => (
        <Button
          key={target}
          size="sm"
          aria-label={`Turn "${inboxTitle(item)}" into ${TARGETS[target].phrase}`}
          onClick={() => convertInboxItem(item.id, target)}>
          {TARGETS[target].label}
        </Button>
      ))}
    </div>
  );
}
