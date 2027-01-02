import type { ReactNode } from 'react';
import { shortId } from '@/domain/listedRuns';
import type { ListedSession } from '@/domain/listedSessions';
import { AnswerChat } from '@/features/answer-chat/AnswerChat';
import { questionPlace } from '@/features/answer-chat/questionPlace';
import { RecordLink } from '@/features/linked-text/RecordLink';
import { useRefusal } from '@/features/sending/useRefusal';
import { useSessionLogStore } from '@/store/sessionLog';
import { useSessionsStore } from '@/store/sessions';
import { Message, TroubleNote, useFollowLatest } from '@/ui';
import { SessionLog } from './SessionLog';

function readOnlyNote({ step, archived_at, archiving }: ListedSession): ReactNode {
  if (archived_at !== null) return 'Archived · Read-only conversation';
  if (archiving) return 'Being archived · Read-only conversation';
  if (step === null) return 'You can write here when the agent asks a question.';
  return (
    <>
      Read-only. You answer and approve in its run,{' '}
      <RecordLink to={{ page: 'run', runId: step.runId, tab: null }}>{shortId(step.runId)}</RecordLink>.
    </>
  );
}

const takesAnswer = ({ step, archived_at, archiving }: ListedSession) => step === null && archived_at === null && !archiving;

export function SessionChat({ session }: { session: ListedSession }) {
  const { log } = useSessionLogStore();
  const { answer } = useSessionsStore();
  const follow = useFollowLatest(log.length);
  const author = session.step ? 'Run agent' : 'Session agent';
  const question = takesAnswer(session) ? session.question : null;
  const { refusal, watch } = useRefusal(session.id);
  const refused = refusal && refusal.about !== (question && questionPlace(question)) ? refusal.text : null;
  return (
    <AnswerChat
      author={author}
      title={session.title}
      question={question}
      onAnswer={(asked, text) => watch(questionPlace(asked), 'The answer was not sent', () => answer(session.id, asked.id, text))}
      follow={follow}
      note={readOnlyNote(session)}>
      <SessionLog author={author} log={log.filter(({ id }) => id !== question?.id)} />
      {refused !== null && (
        <Message author="Nightdokk">
          <TroubleNote tone="quiet">{refused}</TroubleNote>
        </Message>
      )}
    </AnswerChat>
  );
}
