import { modelEffortText } from '@/features/agent-identity/AgentIdentity';
import type { ReactNode } from 'react';
import { eventTrouble } from '@/domain/runTrouble';
import { type Run, type StreamEvent } from '@/domain/types';
import { Attachment, ChatScroll, Message, TroubleNote, type FollowLatest } from '@/ui';
import { ActivityBlock, type ActivityAnswers } from '@/features/agent-activity/AgentActivity';
import { ChatArtifacts } from '@/features/chat-artifacts/ChatArtifacts';

const deliveryLabel = { queued: 'Queued', sent: 'Sent', interrupt: 'Interrupted and sent', cancelled: 'Not sent' };

function SentMessage({ event }: { event: StreamEvent & { kind: 'message' } }) {
  const time = event.at.slice(0, 5);
  const { from } = event;
  return (
    <Message author={from ?? 'You'} mine={!from} meta={from ? time : time + ' · ' + deliveryLabel[event.delivery]}>
      {event.text}
      {event.files.map((file, i) => (
        <Attachment key={i} file={file} />
      ))}
    </Message>
  );
}

function ChatEvent({
  event,
  author,
  question,
  answers,
}: {
  event: StreamEvent;
  author: string;
  question: ReactNode;
  answers: ActivityAnswers;
}) {
  const time = event.at.slice(0, 5);
  switch (event.kind) {
    case 'message':
      return <SentMessage event={event} />;
    case 'reply':
      return (
        <Message author="You" mine meta={time + ' · Answer'}>
          {event.text}
        </Message>
      );
    case 'ask':
      if (question) return <div>{question}</div>;
      return (
        <Message author={author} meta={time + ' · Question'}>
          {event.text}
        </Message>
      );
    case 'text':
    case 'done':
      return (
        <Message author={author} meta={time}>
          {event.text}
        </Message>
      );
    case 'warn':
    case 'error':
      return (
        <Message author={author} meta={time}>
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
      <Message author={run.agentOf?.task ? 'Coordinator' : 'You'} mine={!run.agentOf?.task} meta="Task">
        {run.agentOf?.task ?? run.title}
      </Message>
      {!run.agentOf?.task && (
        <Message author={author} meta={modelEffortText(run)}>
          {run.review.summary}
          {run.artifacts.length > 0 && <ChatArtifacts run={run} onChanges={onChanges} />}
        </Message>
      )}
      {run.stream.map((event, index) => (
        <ChatEvent key={index} event={event} author={author} question={index === lastAsk && question} answers={answers} />
      ))}
      {lastAsk === -1 && question}
      {approval}
    </ChatScroll>
  );
}
