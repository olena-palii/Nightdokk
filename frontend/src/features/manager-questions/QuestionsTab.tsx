import { useId } from 'react';
import { questionText, splitAnswers, type Answer, type Manager, type OpenQuestion } from '@/domain/managers';
import { QuestionPrompt } from '@/features/agent-question/QuestionPrompt';
import { useChatLog } from '@/features/manager-chat/useChatLog';
import { RecordText } from '@/features/record-text/RecordText';
import { useManagersStore } from '@/store/managers';
import { AutoGrowTextArea, Button, EmptyState } from '@/ui';
import { DictationButton, appendDictation } from '@/ui/Dictation';

const counted = (count: number) => `${String(count)} ${count === 1 ? 'answer' : 'answers'}`;
const messageOf = (answers: readonly Answer[]) => answers.map(({ question, answer }) => `${question}\n${answer}`).join('\n\n');

function QuestionForm({ manager, item, onDraft }: { manager: Manager; item: OpenQuestion; onDraft: (draft: string) => void }) {
  const promptId = useId();
  const { question, reason, recommended, draft = '' } = item;
  return (
    <li className="space-y-2">
      <QuestionPrompt
        targetId={question}
        question={questionText(item)}
        promptId={promptId}
        draft={draft}
        onSelect={onDraft}
        note={<RecordText manager={manager}>{reason}</RecordText>}
        recommended={recommended}
      />
      <div className="flex items-center gap-2">
        <AutoGrowTextArea
          aria-label={`Answer to: ${question}`}
          rows={1}
          placeholder="Choose an answer or write your own…"
          value={draft}
          onChange={(event) => onDraft(event.target.value)}
          className="min-w-0 flex-1"
        />
        <DictationButton onText={(text) => onDraft(appendDictation(draft, text))} />
      </div>
    </li>
  );
}

export function QuestionsTab({ manager }: { manager: Manager }) {
  const { draftAnswer, answerQuestions } = useManagersStore();
  const { answers } = splitAnswers(manager.questions);
  const { send } = useChatLog(manager.id, () => `Thank you. I have your ${counted(answers.length)} and look at the plan again.`);
  const sendAll = () => {
    send(messageOf(answers));
    answerQuestions(manager.id);
  };
  if (manager.archivedOn) return <EmptyState>An archived manager waits for no answers.</EmptyState>;
  if (manager.questions.length === 0) return <EmptyState>No open questions.</EmptyState>;
  return (
    <div className="max-w-3xl space-y-6">
      <ol className="space-y-8">
        {manager.questions.map((item) => (
          <QuestionForm
            key={item.question}
            manager={manager}
            item={item}
            onDraft={(draft) => draftAnswer(manager.id, item.question, draft)}
          />
        ))}
      </ol>
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="primary" disabled={answers.length === 0} onClick={sendAll}>
          {answers.length === 0 ? 'Send answers' : `Send ${counted(answers.length)}`}
        </Button>
        <span className="text-style-caption">The manager gets them together, in one message.</span>
      </div>
    </div>
  );
}
