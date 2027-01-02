import { useState } from 'react';
import { roleName } from '@/domain/runMessages';
import type { MessageSender, StreamEvent } from '@/domain/types';
import { RecordLink } from '@/features/linked-text/RecordLink';
import { useManagersStore } from '@/store/managers';
import { Attachment, AutoGrowTextArea, Badge, Button, Face, Message, Portrait } from '@/ui';

export type SentEvent = StreamEvent & { kind: 'message' };

export interface MessageActions {
  onEdit: (message: SentEvent, text: string) => void;
  onTakeBack: (message: SentEvent) => void;
}

function SenderName({ from }: { from: MessageSender }) {
  const { managers, leads, chooseManager, setChatOpen } = useManagersStore();
  const here = [...managers, ...leads].some(({ id, archivedOn }) => id === from.managerId && !archivedOn);
  const openChat = () => {
    chooseManager(from.managerId);
    setChatOpen(true);
  };
  return (
    <>
      {here ? (
        <span onClick={openChat}>
          <RecordLink className="touch-target text-heading" to={{ page: 'manager', managerId: from.managerId, tab: 'overview' }}>
            {from.name}
          </RecordLink>
        </span>
      ) : (
        from.name
      )}
      {' · '}
      {roleName(from)}
    </>
  );
}

function MessageEditor({ message, onSave, onClose }: { message: SentEvent; onSave: (text: string) => void; onClose: () => void }) {
  const [text, setText] = useState(message.text);
  const ready = Boolean(text.trim() || message.files.length);
  return (
    <div className="space-y-2">
      <AutoGrowTextArea
        className="block"
        aria-label="Change the message"
        autoFocus
        onFocus={(e) => e.target.setSelectionRange(e.target.value.length, e.target.value.length)}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="flex justify-end gap-1">
        <Button size="sm" variant="ghost" onClick={onClose}>
          Keep as it was
        </Button>
        <Button size="sm" variant="primary" disabled={!ready} onClick={() => onSave(text.trim())}>
          Save
        </Button>
      </div>
    </div>
  );
}

const MARKS = {
  queued: { tone: 'attention', label: 'Waiting' },
  interrupt: { tone: 'quiet', label: 'Interrupted' },
  cancelled: { tone: 'quiet', label: 'Not delivered' },
  sent: null,
} as const;

export function SentMessage({ event, actions }: { event: SentEvent; actions: MessageActions }) {
  const [editing, setEditing] = useState(false);
  const { from, delivery } = event;
  const mark = MARKS[delivery];
  const changeable = !from && delivery === 'queued';
  return (
    <Message
      author={from ? <SenderName from={from} /> : 'You'}
      mine={!from}
      picture={from ? <Portrait emoji={from.emoji} /> : <Face of="human" size={28} />}
      meta={event.at.slice(0, 5)}
      footer={
        mark && (
          <div className="flex flex-wrap items-center gap-1">
            <Badge tone={mark.tone}>{mark.label}</Badge>
            {changeable && !editing && (
              <>
                <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
                  Edit
                </Button>
                <Button size="sm" variant="ghost" onClick={() => actions.onTakeBack(event)}>
                  Take back
                </Button>
              </>
            )}
          </div>
        )
      }>
      {changeable && editing ? (
        <MessageEditor
          message={event}
          onClose={() => setEditing(false)}
          onSave={(text) => {
            setEditing(false);
            actions.onEdit(event, text);
          }}
        />
      ) : (
        event.text
      )}
      {event.files.map((file, i) => (
        <Attachment key={i} file={file} />
      ))}
    </Message>
  );
}
