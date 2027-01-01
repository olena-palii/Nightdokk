import { useManagerChat } from '@/features/manager-chat/useManagerChat';
import { useManagersStore } from '@/store/managers';
import { FloatingChat } from '@/ui';
import { LeadChat } from './LeadChat';

export function GeneralManagerBot() {
  const { chosen } = useManagersStore();
  const chat = useManagerChat(false);
  if (chosen.lead) {
    return <LeadChat {...chat} />;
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
