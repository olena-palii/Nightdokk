import type { Design } from '@/domain/designs';
import { useDesignManager } from '@/features/design-parts/useDesignManager';
import { useDesignState } from '@/features/design-parts/useDesignState';
import { useChatsStore } from '@/store/chats';
import { Button } from '@/ui';

const isBareIdea = ({ versions, approvals }: Design) =>
  versions.length === 1 && versions[0]?.reason === 'The idea' && approvals.length === 0;

export function Discussion({ design, onTalk }: { design: Design; onTalk: () => void }) {
  const manager = useDesignManager()(design);
  const messages = useChatsStore().managerChatThreads[`design:${design.id}`] ?? [];
  const state = useDesignState()(design);
  return (
    <Button size="sm" variant={state === 'draft' ? 'primary' : undefined} aria-haspopup="dialog" onClick={onTalk}>
      {messages.length > 0 || (manager !== null && !isBareIdea(design)) ? 'Continue discussion' : 'Start discussion'}
    </Button>
  );
}
