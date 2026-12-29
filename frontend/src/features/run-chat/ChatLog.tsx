import { modelEffortText } from '@/features/agent-identity/AgentIdentity';
import type { ReactNode } from 'react';
import { eventTrouble } from '@/domain/runTrouble';
import { type Run, type StreamEvent } from '@/domain/types';
import { Attachment, ChatScroll, Message, TroubleNote, type CrewMember, type FollowLatest } from '@/ui';
import { ActivityBlock, type ActivityAnswers } from '@/features/agent-activity/AgentActivity';
import { ChatArtifacts } from '@/features/chat-artifacts/ChatArtifacts';

const deliveryLabel = { queued: 'Queued', sent: 'Sent', interrupt: 'Interrupted and sent', cancelled: 'Not sent' };

function ChatEvent({
  event,
  author,
  member,
  question,
  answers,
}: {
  event: StreamEvent;
  author: string;
  member: CrewMember;
  question: ReactNode;
  answers: ActivityAnswers;
}) {
  const time = event.at.slice(0, 5);
  switch (event.kind) {
    case 'message':
      return (
        <Message author="You" member={null} meta={time + ' · ' + deliveryLabel[event.delivery]}>
          {event.text}
          {event.files.map((file, i) => (
            <Attachment key={i} file={file} />
          ))}
        </Message>
      );
    case 'reply':
      return (
        <Message author="You" member={null} meta={time + ' · Answer'}>
          {event.text}
        </Message>
      );
    case 'ask':
      if (question) return <div>{question}</div>;
      return (
        <Message author={author} member={member} meta={time + ' · Question'}>
          {event.text}
        </Message>
      );
    case 'text':
    case 'done':
      return (
        <Message author={author} member={member} meta={time}>
          {event.text}
        </Message>
      );
    case 'warn':
    case 'error':
      return (
        <Message author={author} member={member} meta={time}>
          <TroubleNote tone={eventTrouble(event) ?? 'quiet'}>{event.text}</TroubleNote>
        </Message>
      );
    default:
      return (
        <div className="pl-9">
          <ActivityBlock event={event} {...answers} />
        </div>
      );
  }
}

export function ChatLog({
  run,
  author,
  member,
  follow,
  header,
  question,
  approval,
  onChanges,
  answers,
}: {
  answers: ActivityAnswers;
  run: Run;
  author: string;
  member: CrewMember;
  follow: FollowLatest;
  header: ReactNode;
  question: ReactNode;
  approval: ReactNode;
  onChanges: () => void;
}) {
  const lastAsk = run.stream.map((event) => event.kind).lastIndexOf('ask');
  return (
    <ChatScroll follow={follow} frameClassName="chat-log-frame min-h-0 flex-[1_1_0]" className="chat-log h-full">
      {header}
      <Message author="You" member={null} meta="Task">
        {run.title}
      </Message>
      <Message author={author} member={member} meta={modelEffortText(run)}>
        {run.review.summary}
        {run.artifacts.length > 0 && <ChatArtifacts run={run} onChanges={onChanges} />}
      </Message>
      {run.stream.map((event, index) => (
        <ChatEvent key={index} event={event} author={author} member={member} question={index === lastAsk && question} answers={answers} />
      ))}
      {lastAsk === -1 && question}
      {approval}
    </ChatScroll>
  );
}
