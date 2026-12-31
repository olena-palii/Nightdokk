import { Send } from 'lucide-react';
import { useId, useRef } from 'react';
import type { OpenQuestion } from '@/domain/orchestratorRuns';
import { QuestionPrompt } from '@/features/agent-question/QuestionPrompt';
import { useChatDraft } from '@/store/chatDrafts';
import { Button, ChatInput, ChatScroll, Message, useFollowLatest } from '@/ui';
import { useSending } from '@/features/sending/useSending';

export interface RunQuestionProps {
  title: string;
  name: string;
  question: OpenQuestion;
  onAnswer: (text: string) => Promise<void>;
}

export function RunQuestion({ title, name, question, onAnswer }: RunQuestionProps) {
  const place = `${question.session_id}/${String(question.id)}`;
  const { answer, update } = useChatDraft(place);
  const { sending, problem, send } = useSending(place);
  const follow = useFollowLatest(question.id);
  const input = useRef<HTMLTextAreaElement>(null);
  const promptId = useId();
  const ready = answer.trim() !== '' && !sending;
  const submit = async () => {
    if (ready && (await send(() => onAnswer(answer)))) update({ answer: '' });
  };
  return (
    <section aria-label="Session chat" className="run-chat @container flex min-h-0 flex-1 flex-col gap-3">
      <ChatScroll follow={follow} frameClassName="chat-log-frame min-h-0 flex-[1_1_0]" className="chat-log h-full">
        <Message author="You" mine meta="Task">
          {title}
        </Message>
        <Message author="Agent" meta="Needs your answer">
          <QuestionPrompt
            question={question.prompt}
            targetId={name}
            promptId={promptId}
            draft={answer}
            onSelect={(value) => {
              update({ answer: value });
              input.current?.focus({ preventScroll: true });
            }}
          />
        </Message>
      </ChatScroll>
      <div className="shrink-0" data-chat-footer>
        <div className="border-t border-divider pt-3">
          <ChatInput
            inputRef={input}
            label={`Reply to ${name}`}
            placeholder="Write your answer…"
            describedBy={promptId}
            value={answer}
            onChange={(value) => update({ answer: value })}
            onSubmit={() => void submit()}
            problem={problem && `The answer was not sent: ${problem}`}
            actions={
              <Button size="sm" variant="primary" disabled={!ready} onClick={() => void submit()}>
                <Send size={14} />
                Reply
              </Button>
            }
          />
        </div>
      </div>
    </section>
  );
}
