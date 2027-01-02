import { isClosed, type Design } from '@/domain/designs';
import { STATUS_LABELS } from '@/features/design-parts/labels';
import { useDesignManager } from '@/features/design-parts/useDesignManager';
import { useChatLog } from '@/features/manager-chat/useChatLog';
import { useChatsStore } from '@/store/chats';
import { useDesignsStore } from '@/store/designs';
import { useRunsStore } from '@/store/runs';
import { FloatingChat } from '@/ui';
import { designReply, greeting, waitsForReason } from './designReplies';

interface DesignTalkProps {
  design: Design;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  placed?: 'beside' | 'over';
}

const CANCEL = { label: 'We do not need it', prompt: 'We do not need it' };
const MANAGER = 'Manager';
const KEEP = { label: 'Keep it', prompt: 'Keep it' };

export function DesignTalk({ design, open, onOpenChange, placed }: DesignTalkProps) {
  const { write, moveTo } = useDesignsStore();
  const manager = useDesignManager()(design);
  const { runs } = useRunsStore();
  const title = manager?.name ?? design.title;
  const thread = `design:${design.id}`;
  const lastReply = useChatsStore().managerChatThreads[thread]?.at(-1)?.text;
  const { messages, send } = useChatLog(thread, (prompt) =>
    designReply(prompt, {
      design,
      manager: manager?.name ?? MANAGER,
      lastReply,
      runs,
      write: (version) => write(design.id, version),
      moveTo: (status, text) => moveTo(design.id, status, text),
    }),
  );
  return (
    <FloatingChat
      title={title}
      author={MANAGER}
      emoji={manager?.emoji}
      subtitle={`Manager, ${design.id}`}
      badgeLabel={STATUS_LABELS[design.status]}
      badgeTone="quiet"
      open={open}
      launcher={placed === undefined}
      docked={placed === 'beside'}
      onOpenChange={onOpenChange}
      quickActions={isClosed(design) ? [] : [waitsForReason(lastReply) ? KEEP : CANCEL]}
      welcome={greeting(design)}
      messages={messages}
      inputLabel={`Write to ${title}`}
      inputPlaceholder="Write to the manager…"
      onSend={send}
    />
  );
}
