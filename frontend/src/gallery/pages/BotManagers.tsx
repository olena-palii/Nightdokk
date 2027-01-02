import { useState } from 'react';
import { Badge, Face, FloatingChat, HumanLabel, Message, Portrait, RobotBubble, SpeechBubble } from '@/ui';
import { EmojiPicker } from '@/features/emoji-picker/EmojiPicker';
import { Example, Section } from '@/gallery/chrome';

const ASKS = ['Answer', 'Approve plan', 'Permission', 'Failed', 'Review ready'];

function ManagerEmojiSection() {
  const [emoji, setEmoji] = useState('🏦');
  return (
    <Section title="Emoji of a manager">
      <EmojiPicker label="Change the emoji" value={emoji} onChange={setEmoji} />
    </Section>
  );
}

function BubbleSections() {
  return (
    <>
      <Section title="Agent of a task, with a bubble when it asks for something" className="flex-col items-stretch">
        <div className="flex flex-wrap items-center gap-4">
          {ASKS.map((ask) => (
            <RobotBubble key={ask} ask={ask} onClick={() => {}} />
          ))}
          <RobotBubble ask={null} onClick={() => {}} />
        </div>
      </Section>

      <Section title="Large speech bubble" className="flex-col items-stretch">
        <SpeechBubble large>
          <p className="text-style-body">
            The two roundings disagree by one cent per row. I need your call on which one the export should keep.
          </p>
        </SpeechBubble>
      </Section>
    </>
  );
}

function ChatMessageSection() {
  return (
    <Section title="Chat messages with a picture" className="flex-col items-stretch">
      <Message
        author="Statement import · Manager"
        picture={<Portrait emoji="🏦" />}
        meta="09:12"
        footer={<Badge tone="attention">Waiting</Badge>}>
        Add a test with two equal payments on one day.
      </Message>
      <Message author="You" mine picture={<Face of="human" size={28} />} meta="09:06">
        Also show how many rows were skipped.
      </Message>
    </Section>
  );
}

export function BotManagersPage() {
  const [messages, setMessages] = useState([
    {
      id: 'm1',
      sender: 'assistant' as const,
      text: 'Boards Manager ready. Ask me to summarize blockers, reprioritize stories, or draft follow-up tasks.',
      at: 'now',
    },
    {
      id: 'm-woken',
      sender: 'system' as const,
      text: 'Woken at 09:14 · 2 things happened',
      events: [{ text: 'run-126 waits for approval', href: '#/run/run-126' }, { text: 'Every morning at 9:00: read what is done' }],
    },
    {
      id: 'm2',
      sender: 'user' as const,
      text: 'Summarize what is waiting for review.',
      at: 'now',
    },
    {
      id: 'm3',
      sender: 'assistant' as const,
      text: '2 tasks are awaiting your review across Prototype Refactor and Release v0.2.',
      at: 'now',
    },
  ]);

  const handleSend = (text: string) =>
    setMessages((prev) => [
      ...prev,
      { id: `u-${String(prev.length + 1)}`, sender: 'user', text, at: 'now' },
      {
        id: `a-${String(prev.length + 2)}`,
        sender: 'assistant',
        text: `Preview reply for: "${text}"`,
        at: 'now',
      },
    ]);

  const quickActions = [
    { label: 'Summarize blockers', prompt: 'Summarize blockers on this board' },
    { label: 'Draft next tasks', prompt: 'Draft follow-up tasks for open stories' },
  ];

  return (
    <div className="flex flex-col gap-6">
      <BubbleSections />

      <Section title="Human Task Label">
        <HumanLabel />
      </Section>

      <ChatMessageSection />

      <Section title="Closed Launcher Pills">
        <Example title="With unread badge">
          <FloatingChat
            title="Boards Manager"
            subtitle="Prototype Refactor"
            quickActions={quickActions}
            welcome="Ask Boards Manager to summarize blockers or draft tasks."
            inputLabel="Ask Boards Manager"
            inputPlaceholder="Ask Boards Manager…"
            messages={messages}
            unreadCount={2}
            embedded
            onSend={handleSend}
          />
        </Example>
        <Example title="Default state">
          <FloatingChat
            title="Prevention Manager"
            subtitle="Issues & prevention"
            quickActions={quickActions}
            welcome="Ask Prevention Manager to review recurring tags."
            inputLabel="Ask Prevention Manager"
            inputPlaceholder="Ask Prevention Manager…"
            messages={messages.slice(0, 1)}
            embedded
            onSend={handleSend}
          />
        </Example>
      </Section>

      <Section title="Expanded Chat Panel" className="flex-col items-stretch">
        <FloatingChat
          title="Boards Manager"
          subtitle="Prototype Refactor · 2 waiting"
          badgeLabel="2 waiting"
          badgeTone="attention"
          quickActions={quickActions}
          welcome="Ask Boards Manager to summarize blockers, reprioritize stories, or draft follow-up tasks."
          inputLabel="Ask Boards Manager"
          inputPlaceholder="Ask Boards Manager…"
          messages={messages}
          embedded
          defaultOpen
          onSend={handleSend}
        />
      </Section>
      <ManagerEmojiSection />
    </div>
  );
}
