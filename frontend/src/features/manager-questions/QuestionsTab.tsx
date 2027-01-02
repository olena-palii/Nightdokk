import { openQuestions, type Design } from '@/domain/designs';
import { splitAnswers, type Answer, type Manager } from '@/domain/managers';
import { QuestionForm } from '@/features/agent-question/QuestionForm';
import { askersOf, countedQuestions } from '@/features/design-questions/askers';
import { DesignQuestions } from '@/features/design-questions/DesignQuestions';
import { useDesignFinished } from '@/features/design-parts/useDesignState';
import { SendAnswers, countedAnswers } from '@/features/design-questions/SendAnswers';
import { useDesignsAsking } from '@/features/design-questions/useDesignsAsking';
import { RecordLink } from '@/features/linked-text/RecordLink';
import { useChatLog } from '@/features/manager-chat/useChatLog';
import { RecordText } from '@/features/record-text/RecordText';
import { useManagersStore } from '@/store/managers';
import { EmptyState } from '@/ui';

const messageOf = (answers: readonly Answer[]) => answers.map(({ question, answer }) => `${question}\n${answer}`).join('\n\n');

function OwnQuestions({ manager }: { manager: Manager }) {
  const { draftAnswer, answerQuestions } = useManagersStore();
  const { answers } = splitAnswers(manager.questions);
  const { send } = useChatLog(manager.id, () => `Thank you. I have your ${countedAnswers(answers.length)} and look at the plan again.`);
  const sendAll = () => {
    send(messageOf(answers));
    answerQuestions(manager.id);
  };
  return (
    <div className="max-w-3xl space-y-6">
      <ol className="space-y-8">
        {manager.questions.map((item) => (
          <QuestionForm
            key={item.question}
            item={item}
            note={<RecordText manager={manager}>{item.reason}</RecordText>}
            onDraft={(draft) => draftAnswer(manager.id, item.question, draft)}
          />
        ))}
      </ol>
      <SendAnswers ready={answers.length} note="The manager gets them together, in one message." onSend={sendAll} />
    </div>
  );
}

function QuestionsOfDesign({ design }: { design: Design }) {
  const { managers, leads } = useManagersStore();
  const finished = useDesignFinished()(design);
  const askers = askersOf(design, finished, [...managers, ...leads]).map(({ name }) => name);
  return (
    <section aria-label={design.title} className="space-y-3 border-t border-divider pt-4 first:border-t-0 first:pt-0">
      <div className="[overflow-wrap:anywhere]">
        <h2 className="text-style-subheading">
          <RecordLink to={{ page: 'designs', designId: design.id }}>{design.title}</RecordLink>
        </h2>
        <p className="text-style-caption">
          {countedQuestions(openQuestions(design, finished).length)} of {askers.join(' and ')}
        </p>
      </div>
      <DesignQuestions design={design} />
    </section>
  );
}

export function QuestionsTab({ manager, withDesigns = false }: { manager: Manager; withDesigns?: boolean }) {
  const asking = useDesignsAsking(manager);
  const designs = withDesigns ? asking : [];
  if (manager.archivedOn) return <EmptyState>An archived manager waits for no answers.</EmptyState>;
  if (manager.questions.length === 0 && designs.length === 0) return <EmptyState>No open questions.</EmptyState>;
  return (
    <div className="space-y-8">
      {manager.questions.length > 0 ? <OwnQuestions manager={manager} /> : null}
      {designs.length > 0 ? (
        <div className="space-y-6">
          {designs.map((design) => (
            <QuestionsOfDesign key={design.id} design={design} />
          ))}
        </div>
      ) : null}
    </div>
  );
}
