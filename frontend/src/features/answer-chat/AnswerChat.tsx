import { Send } from 'lucide-react';
import type { ReactNode } from 'react';
import type { OpenQuestion } from '@/domain/orchestratorRuns';
import { QuestionPrompt } from '@/features/agent-question/QuestionPrompt';
import { Button, ChatInput, ChatScroll, Message, type FollowLatest } from '@/ui';
import { useAnswer, type Answer } from './useAnswer';

function AnswerBox({ title, answer }: { title: string; answer: Answer }) {
  return (
    <div className="border-t border-divider pt-3">
      <ChatInput
        inputRef={answer.input}
        label={`Reply to ${title}`}
        placeholder="Write your answer…"
        describedBy={answer.promptId}
        value={answer.answer}
        onChange={answer.write}
        onSubmit={answer.submit}
        problem={answer.problem && `The answer was not sent: ${answer.problem}`}
        actions={
          <Button size="sm" variant="primary" disabled={!answer.ready} onClick={answer.submit}>
            <Send size={14} />
            Reply
          </Button>
        }
      />
    </div>
  );
}

function AskedQuestion({ title, question, answer }: { title: string; question: OpenQuestion; answer: Answer }) {
  return (
    <Message author="Agent" meta="Needs your answer">
      <QuestionPrompt
        question={question.prompt}
        targetId={title}
        promptId={answer.promptId}
        draft={answer.answer}
        onSelect={(value) => {
          answer.write(value);
          answer.input.current?.focus({ preventScroll: true });
        }}
      />
    </Message>
  );
}

export interface AnswerChatProps {
  title: string;
  question: OpenQuestion | null;
  onAnswer: (question: OpenQuestion, text: string) => Promise<void>;
  follow: FollowLatest;
  note?: ReactNode;
  children?: ReactNode;
}

export function AnswerChat({ title, question, onAnswer, follow, note, children }: AnswerChatProps) {
  const answer = useAnswer(question, onAnswer);
  return (
    <section aria-label="Session chat" className="run-chat @container flex min-h-0 flex-1 flex-col gap-3">
      <ChatScroll follow={follow} frameClassName="chat-log-frame min-h-0 flex-[1_1_0]" className="chat-log h-full">
        <Message author="You" mine meta="Task">
          {title}
        </Message>
        {children}
        {question && <AskedQuestion title={title} question={question} answer={answer} />}
      </ChatScroll>
      <div className="shrink-0" data-chat-footer>
        {question ? <AnswerBox title={title} answer={answer} /> : <p className="border-t border-divider pt-3 text-style-caption">{note}</p>}
      </div>
    </section>
  );
}
