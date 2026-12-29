import { FloatingChat } from '@/ui';
import { useManagerChat } from '@/features/manager-chat/useManagerChat';
import { inboxReply } from './inboxReplies';
import { useProjectsStore } from '@/store/projects';
import { useBoardsStore } from '@/store/boards';
import { useInboxStore } from '@/store/inbox';
import { useAttention } from '@/store/attention';

export interface InboxManagerBotProps {
  defaultOpen?: boolean;
  embedded?: boolean;
}

export function InboxManagerBot({ defaultOpen = false, embedded = false }: InboxManagerBotProps) {
  const { inbox } = useAttention();
  const { projects, selectedProjectIds } = useProjectsStore();
  const { boards, stories, addBoard, addStory, addTask } = useBoardsStore();
  const { dismissInboxItem } = useInboxStore();
  const chat = useManagerChat(defaultOpen, (prompt) =>
    inboxReply(prompt, {
      inbox,
      projects,
      selectedProjectIds,
      boards,
      stories,
      addBoard,
      addStory,
      addTask,
      dismissInboxItem,
    }),
  );

  return (
    <FloatingChat
      {...chat}
      badgeLabel={`${String(inbox.length)} inbox`}
      badgeTone={inbox.length > 0 ? 'attention' : 'quiet'}
      embedded={embedded}
      quickActions={[
        ...chat.quickActions,
        { label: 'Summarize inbox', prompt: 'Summarize inbox' },
        { label: 'Suggest next', prompt: 'Suggest what to do with top item' },
        { label: 'Auto-triage top', prompt: 'Auto-triage top inbox item' },
      ]}
      welcome={
        <>
          Hi! I can route your <strong>{inbox.length}</strong> inbox items into boards, stories, or tasks. Try{' '}
          <span className="text-style-code">create story: ...</span>, <span className="text-style-code">create board: ...</span>, or{' '}
          <span className="text-style-code">auto-triage</span>.
        </>
      }
      inputPlaceholder="Route inbox or type create story: …"
    />
  );
}
