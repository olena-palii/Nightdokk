import { Send } from 'lucide-react';
import { useState, type RefObject } from 'react';

import { Button, ChatInput } from '@/ui';
import type { useChatDraft } from '@/store/chatDrafts';

export interface ComposerMode {
  answering: boolean;
  running: boolean;
  live: boolean;
  ready: boolean;
}

interface ComposerProps {
  runId: string;
  author: string;
  input: RefObject<HTMLTextAreaElement | null>;
  promptId: string;
  chat: ReturnType<typeof useChatDraft>;
  mode: ComposerMode;
  onSend: (interrupt: boolean) => string | null;
}

function placeholderText({ running, live }: ComposerMode): string {
  if (running) return 'Send a correction or ask a question…';
  return live ? 'Write your next message…' : 'Queue instructions for when the agent runs…';
}

function boxText(runId: string, author: string, mode: ComposerMode) {
  if (mode.answering) return { label: `Reply to ${runId}`, placeholder: 'Write your answer…' };
  return { label: `Message ${author}`, placeholder: placeholderText(mode) };
}

function ComposerButtons({ mode, onSend }: { mode: ComposerMode; onSend: (interrupt: boolean) => void }) {
  const { answering, running, live, ready } = mode;
  return (
    <>
      {running && (
        <Button size="sm" disabled={!ready} onClick={() => onSend(true)}>
          Interrupt
        </Button>
      )}
      <Button size="sm" variant="primary" disabled={!ready} onClick={() => onSend(false)}>
        <Send size={14} />
        {answering ? 'Reply' : live ? 'Send' : 'Queue'}
      </Button>
    </>
  );
}

export function ChatComposer({ runId, author, input, promptId, chat, mode, onSend }: ComposerProps) {
  const { draft, files, answer, update } = chat;
  const { answering } = mode;
  const [problem, setProblem] = useState<string | null>(null);
  const send = (interrupt: boolean) => setProblem(onSend(interrupt));
  return (
    <div className="border-t border-divider pt-3">
      <ChatInput
        inputRef={input}
        {...boxText(runId, author, mode)}
        describedBy={answering ? promptId : undefined}
        value={answering ? answer : draft}
        onChange={(value) => update(answering ? { answer: value } : { draft: value })}
        onSubmit={() => send(false)}
        attachments={{ files, onChange: (next) => update({ files: next }) }}
        problem={problem}
        note="Simulated chat"
        actions={<ComposerButtons mode={mode} onSend={send} />}
      />
    </div>
  );
}
