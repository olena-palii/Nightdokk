import { isClosed, managerOf, type Design } from '@/domain/designs';
import { STATUS_LABELS } from '@/features/design-parts/labels';
import { useChatLog } from '@/features/manager-chat/useChatLog';
import { useChatsStore } from '@/store/chats';
import { useDesignsStore } from '@/store/designs';
import { useManagersStore } from '@/store/managers';
import { FloatingChat } from '@/ui';
import { designReply, greeting, waitsForReason } from './designReplies';

interface DesignTalkProps {
  design: Design;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const CANCEL = { label: 'We do not need it', prompt: 'We do not need it' };
const MANAGER = 'Manager';
const KEEP = { label: 'Keep it', prompt: 'Keep it' };

export function DesignTalk({ design, open, onOpenChange }: DesignTalkProps) {
  const { write, moveTo } = useDesignsStore();
  const manager = managerOf(design);
  const title = manager ?? design.title;
  const lead = useManagersStore().managers.find(({ name }) => name === manager);
  const thread = `design:${design.id}`;
  const lastReply = useChatsStore().managerChatThreads[thread]?.at(-1)?.text;
  const { messages, send } = useChatLog(thread, (prompt) =>
    designReply(prompt, {
      design,
      manager: manager ?? MANAGER,
      lastReply,
      write: (version) => write(design.id, version),
      moveTo: (status, text) => moveTo(design.id, status, text),
    }),
  );
  return (
    <FloatingChat
      title={title}
      author={MANAGER}
      emoji={lead?.emoji}
      subtitle={`Manager, ${design.id}`}
      badgeLabel={STATUS_LABELS[design.status]}
      badgeTone="quiet"
      open={open}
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
