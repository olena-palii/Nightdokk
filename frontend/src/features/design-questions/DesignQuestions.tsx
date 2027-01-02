import { isParted, partsOf } from '@/domain/designParts';
import { openQuestions, type Design, type DesignQuestion } from '@/domain/designs';
import { textOf } from '@/domain/designText';
import { splitAnswers } from '@/domain/managers';
import { QuestionForm } from '@/features/agent-question/QuestionForm';
import { RecordText } from '@/features/record-text/RecordText';
import { useDesignFinished } from '@/features/design-parts/useDesignState';
import { useDesignsStore } from '@/store/designs';
import { useProjectSetupStore } from '@/store/projectSetup';
import { useManagersStore } from '@/store/managers';
import { cx, focusRing } from '@/ui';
import { SendAnswers } from './SendAnswers';

const APPROVES = 'The design is approved with your answers.';
const ASKS_APPROVAL = 'Approve appears once your answers are in the design.';
const WAITS = 'The design waits until you answer all of them.';

interface DesignQuestionsProps {
  design: Design;
  onSent?: (left: number) => void;
  onPart?: (title: string) => void;
}

function PartLink({ design, item, onPart }: { design: Design; item: DesignQuestion; onPart: (title: string) => void }) {
  const text = textOf(design);
  const { part } = item;
  if (!part || !isParted(text) || !partsOf(text).some(({ title }) => title === part)) return null;
  return (
    <button
      type="button"
      onClick={() => onPart(part)}
      className={cx('touch-target cursor-pointer rounded-control text-accent-text underline underline-offset-3', focusRing)}>
      Part: {part}
    </button>
  );
}

export function DesignQuestions({ design, onSent, onPart }: DesignQuestionsProps) {
  const { draftAnswer, answerQuestions } = useDesignsStore();
  const { managers, leads } = useManagersStore();
  const { setupOf } = useProjectSetupStore();
  const done = setupOf(design.projectId).decides === 'you' ? ASKS_APPROVAL : APPROVES;
  const questions = openQuestions(design, useDesignFinished()(design));
  const { answers, open } = splitAnswers(questions);
  const send = () => {
    answerQuestions(design.id);
    onSent?.(open.length);
  };
  return (
    <div className="max-w-3xl space-y-6">
      <ol className="space-y-8">
        {questions.map((item) => {
          const asker = [...managers, ...leads].find(({ id }) => id === item.askedBy);
          return (
            <QuestionForm
              key={item.question}
              item={item}
              note={
                <>
                  {asker ? <RecordText manager={asker}>{item.reason}</RecordText> : item.reason}{' '}
                  {onPart ? <PartLink design={design} item={item} onPart={onPart} /> : null}
                </>
              }
              onDraft={(draft) => draftAnswer(design.id, item.question, draft)}
            />
          );
        })}
      </ol>
      <SendAnswers ready={answers.length} note={answers.length > 0 && open.length > 0 ? WAITS : done} onSend={send} />
    </div>
  );
}
