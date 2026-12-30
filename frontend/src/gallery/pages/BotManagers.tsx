import { useState } from 'react';
import { FloatingChat, HumanLabel, RobotBubble, type StatusTone } from '@/ui';
import { EmojiPicker } from '@/features/emoji-picker/EmojiPicker';
import { Example, Section } from '@/gallery/chrome';

const ROBOT_BUBBLE_DEMOS: readonly { label: string; tone: StatusTone }[] = [
  { label: "Let's start?", tone: 'attention' },
  { label: 'Planning', tone: 'quiet' },
  { label: 'Answer question', tone: 'attention' },
  { label: 'Approve plan', tone: 'attention' },
  { label: 'Queued', tone: 'quiet' },
  { label: 'Running', tone: 'quiet' },
  { label: 'Needs you', tone: 'attention' },
  { label: 'Resumes 14:30', tone: 'quiet' },
  { label: 'Failed', tone: 'danger' },
  { label: 'Review ready', tone: 'review' },
  { label: 'Done', tone: 'quiet' },
];

function ManagerEmojiSection() {
  const [emoji, setEmoji] = useState('🏦');
  return (
    <Section title="Emoji of a manager">
      <EmojiPicker label="Change the emoji" value={emoji} onChange={setEmoji} />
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
      <Section title="Speaking Robot Status Bubbles" className="flex-col items-stretch">
        <div className="flex flex-wrap items-center gap-4">
          {ROBOT_BUBBLE_DEMOS.map((item) => (
            <RobotBubble key={item.label} {...item} onClick={() => {}} />
          ))}
        </div>
      </Section>

      <Section title="Human Task Label">
        <HumanLabel />
      </Section>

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
