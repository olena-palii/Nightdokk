import { Send } from 'lucide-react';
import { useState, type RefObject } from 'react';

import { Button, ChatInput } from '@/ui';
import type { useChatDraft } from '@/store/chatDrafts';

export interface ComposerMode {
  answering: boolean;
  pending: boolean;
  running: boolean;
  finished: boolean;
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

function placeholderText({ running, finished }: ComposerMode): string {
  if (running) return 'Send a correction or ask a question…';
  return finished ? 'Write your next message…' : 'Queue instructions for when the agent runs…';
}

function boxText(runId: string, author: string, mode: ComposerMode) {
  if (mode.answering) return { label: `Reply to ${runId}`, placeholder: 'Write your answer…' };
  return { label: `Message ${author}`, placeholder: placeholderText(mode) };
}

function ComposerButtons({
  mode,
  correction,
  onToggleCorrection,
  onSend,
}: {
  mode: ComposerMode;
  correction: boolean;
  onToggleCorrection: (correction: boolean) => void;
  onSend: (interrupt: boolean) => void;
}) {
  const { answering, pending, running, finished, ready } = mode;
  return (
    <>
      {pending && (
        <Button size="sm" variant="ghost" onClick={() => onToggleCorrection(!correction)}>
          {answering ? 'Queue a correction' : 'Back to answer'}
        </Button>
      )}
      {running && (
        <Button size="sm" disabled={!ready} onClick={() => onSend(true)}>
          Interrupt and send
        </Button>
      )}
      <Button size="sm" variant="primary" disabled={!ready} onClick={() => onSend(false)}>
        <Send size={14} />
        {answering ? 'Reply' : running || finished ? 'Send' : 'Queue'}
      </Button>
    </>
  );
}

export function ChatComposer({ runId, author, input, promptId, chat, mode, onSend }: ComposerProps) {
  const { draft, files, answer, correction, update } = chat;
  const { answering, pending } = mode;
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
        attachments={
          answering
            ? undefined
            : {
                files,
                onChange: (next) => update({ files: next }),
                onAdded: () => {
                  if (pending) update({ correction: true });
                },
              }
        }
        problem={problem}
        note="Simulated chat"
        actions={
          <ComposerButtons mode={mode} correction={correction} onSend={send} onToggleCorrection={(next) => update({ correction: next })} />
        }
      />
    </div>
  );
}
