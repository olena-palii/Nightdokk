import { modelEffortText } from '@/features/agent-identity/AgentIdentity';
import type { ReactNode } from 'react';
import { newId } from '@/domain/newId';
import { eventTrouble } from '@/domain/runTrouble';
import { type Run, type StreamEvent } from '@/domain/types';
import { Attachment, ChatScroll, Face, Message, TroubleNote, type FollowLatest, AgentIcon } from '@/ui';
import { ActivityBlock, type ActivityAnswers } from '@/features/agent-activity/AgentActivity';
import { ChatArtifacts } from '@/features/chat-artifacts/ChatArtifacts';
import { SentMessage, type MessageActions } from '@/features/run-message/SentMessage';

const messageKeys = new WeakMap<StreamEvent, string>();

function keyOf(message: StreamEvent): string {
  const key = messageKeys.get(message) ?? newId();
  messageKeys.set(message, key);
  return key;
}

const AGENT = <AgentIcon frame="portrait" />;
const HUMAN = <Face of="human" size={28} />;

function Reply({ event }: { event: StreamEvent & { kind: 'reply' } }) {
  return (
    <Message author="You" mine picture={HUMAN} meta={event.at.slice(0, 5) + ' · Answer'}>
      {event.text}
      {event.files?.map((file, i) => (
        <Attachment key={i} file={file} />
      ))}
    </Message>
  );
}

function Opening({ run, author, onChanges }: { run: Run; author: string; onChanges: () => void }) {
  const task = run.agentOf?.task;
  return (
    <>
      <Message author={task ? 'Nightdokk' : 'You'} mine={!task} picture={task ? AGENT : HUMAN} meta="Task">
        {task ?? run.title}
      </Message>
      {!task && (
        <Message author={author} picture={AGENT} meta={modelEffortText(run)}>
          {run.review.summary}
          {run.artifacts.length > 0 && <ChatArtifacts run={run} onChanges={onChanges} />}
        </Message>
      )}
    </>
  );
}

function ChatEvent({
  event,
  author,
  question,
  answers,
  actions,
}: {
  actions: MessageActions;
  event: StreamEvent;
  author: string;
  question: ReactNode;
  answers: ActivityAnswers;
}) {
  const time = event.at.slice(0, 5);
  switch (event.kind) {
    case 'message':
      return <SentMessage event={event} actions={actions} />;
    case 'reply':
      return <Reply event={event} />;
    case 'ask':
      if (question) return <div>{question}</div>;
      return (
        <Message author={author} picture={AGENT} meta={time + ' · Question'}>
          {event.text}
        </Message>
      );
    case 'text':
    case 'done':
      return (
        <Message author={author} picture={AGENT} meta={time}>
          {event.text}
        </Message>
      );
    case 'warn':
    case 'error':
      return (
        <Message author={author} picture={AGENT} meta={time}>
          <TroubleNote tone={eventTrouble(event) ?? 'quiet'}>{event.text}</TroubleNote>
        </Message>
      );
    default:
      return (
        <div className="pl-10.5">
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
  actions,
}: {
  actions: MessageActions;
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
      <Opening run={run} author={author} onChanges={onChanges} />
      {run.stream.map((event, index) => (
        <ChatEvent
          key={event.kind === 'message' ? keyOf(event) : index}
          event={event}
          author={author}
          question={index === lastAsk && question}
          answers={answers}
          actions={actions}
        />
      ))}
      {lastAsk === -1 && question}
      {approval}
    </ChatScroll>
  );
}
