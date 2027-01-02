import type { Design } from '@/domain/designs';
import { STATE_LABELS } from '@/features/design-parts/labels';
import { useDesignManager } from '@/features/design-parts/useDesignManager';
import { useDesignFinished, useDesignState } from '@/features/design-parts/useDesignState';
import { useChatLog } from '@/features/manager-chat/useChatLog';
import { useDesignsStore } from '@/store/designs';
import { FloatingChat } from '@/ui';
import { designReply, greeting } from './designReplies';

interface DesignTalkProps {
  design: Design;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  placed?: 'beside' | 'over';
}

const MANAGER = 'Manager';

export function DesignTalk({ design, open, onOpenChange, placed }: DesignTalkProps) {
  const { write } = useDesignsStore();
  const manager = useDesignManager()(design);
  const finished = useDesignFinished()(design);
  const state = useDesignState()(design);
  const title = manager?.name ?? design.title;
  const { messages, send } = useChatLog(`design:${design.id}`, (prompt) =>
    designReply(prompt, {
      design,
      manager: manager?.name ?? MANAGER,
      finished,
      write: (version) => write(design.id, version),
    }),
  );
  return (
    <FloatingChat
      title={title}
      author={MANAGER}
      emoji={manager?.emoji}
      subtitle={`Manager, ${design.id}`}
      badgeLabel={STATE_LABELS[state]}
      badgeTone="quiet"
      open={open}
      quickActions={[]}
      launcher={placed === undefined}
      docked={placed === 'beside'}
      onOpenChange={onOpenChange}
      welcome={greeting(design, finished)}
      messages={messages}
      inputLabel={`Write to ${title}`}
      inputPlaceholder="Write to the manager…"
      onSend={send}
    />
  );
}
