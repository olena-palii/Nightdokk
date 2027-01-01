import { useManagerChat } from '@/features/manager-chat/useManagerChat';
import { useManagersStore } from '@/store/managers';
import { FloatingChat } from '@/ui';

export function GeneralManagerBot() {
  const { chosen } = useManagersStore();
  const chat = useManagerChat(false);
  if (chosen.lead) {
    return (
      <FloatingChat
        {...chat}
        welcome="Write anything about the project. I make a task of something small, a board of something large, and keep your ideas."
        inputPlaceholder="Write or dictate anything…"
      />
    );
  }
  return (
    <FloatingChat
      {...chat}
      quickActions={[
        ...chat.quickActions,
        { label: 'Open questions', prompt: 'What are your open questions?' },
        { label: 'Which profile?', prompt: 'Which profile does a task get?' },
      ]}
      welcome={
        <>
          I lead {chosen.name}. Ask me about the plan, the open questions or what is out of scope. To change the goal, type{' '}
          <span className="text-style-code">new goal: ...</span>.
        </>
      }
      inputPlaceholder={`Ask about ${chosen.name}…`}
    />
  );
}
