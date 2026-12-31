import { useState } from 'react';
import { reopenStatus, type Design, type DesignStatus } from '@/domain/designs';
import { useDesignManager } from '@/features/design-parts/useDesignManager';
import { reopenedReply } from '@/features/design-talk/designReplies';
import { timeNow } from '@/features/manager-chat/useChatLog';
import { useChatsStore } from '@/store/chats';
import { useDesignsStore } from '@/store/designs';
import { Button } from '@/ui';
import { CancelDialog } from './CancelDialog';

export function DesignSteps({ design, onTalk }: { design: Design; onTalk: () => void }) {
  const { moveTo } = useDesignsStore();
  const { managerChatThreads, appendManagerChat } = useChatsStore();
  const [cancelling, setCancelling] = useState(false);
  const reopened = reopenStatus(design);
  const thread = `design:${design.id}`;
  const messages = managerChatThreads[thread] ?? [];
  const talked = useDesignManager()(design) !== null || messages.length > 0;
  const reopen = (status: DesignStatus) => {
    moveTo(design.id, status);
    if (messages.length === 0) return;
    const id = `a-${String(Date.now())}-${String(messages.length)}`;
    appendManagerChat(thread, [{ id, sender: 'assistant', text: reopenedReply(design), at: timeNow() }]);
  };
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <Button size="sm" variant={design.status === 'idea' ? 'primary' : undefined} aria-haspopup="dialog" onClick={onTalk}>
        {talked ? 'Continue discussion' : 'Start discussion'}
      </Button>
      {reopened ? (
        <Button size="sm" onClick={() => reopen(reopened)}>
          Reopen
        </Button>
      ) : (
        <Button size="sm" aria-haspopup="dialog" onClick={() => setCancelling(true)}>
          Cancel design
        </Button>
      )}
      {cancelling ? <CancelDialog design={design} onClose={() => setCancelling(false)} /> : null}
    </div>
  );
}
