import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import type { InboxConversion } from '@/domain/types';
import { InboxConversionNotice } from './InboxConversionNotice';
import { InboxConvertActions } from './InboxConvertActions';
import { useInboxStore } from '@/store/inbox';
import { useBoardsStore } from '@/store/boards';
import { useNotesStore } from '@/store/notes';
import { useIssuesStore } from '@/store/issues';
import { useDesignsStore } from '@/store/designs';

const TEXT = 'Add keyboard shortcut (Cmd+K) for quick feature-flag toggle in dev mode';

function Inbox({ onOpen }: { onOpen: (conversion: InboxConversion) => void }) {
  const { inbox } = useInboxStore();
  const { tasks } = useBoardsStore();
  const { notes } = useNotesStore();
  const { issues } = useIssuesStore();
  const { designs } = useDesignsStore();
  const [visible, setVisible] = useState(true);
  return (
    <>
      <button type="button" onClick={() => setVisible((previous) => !previous)}>
        Toggle inbox
      </button>
      {visible ? (
        <>
          <InboxConversionNotice onOpen={onOpen} />
          {inbox.map((item) => (
            <InboxConvertActions key={item.id} item={item} />
          ))}
        </>
      ) : null}
      <ul aria-label="Tasks">
        {tasks.map((task) => (
          <li key={task.id}>{task.title}</li>
        ))}
      </ul>
      <ul aria-label="Notes">
        {notes.map((note) => (
          <li key={note.id}>{note.title}</li>
        ))}
      </ul>
      <ul aria-label="Issues">
        {issues.map((issue) => (
          <li key={issue.id}>{issue.title}</li>
        ))}
      </ul>
      <ul aria-label="Designs">
        {designs.map((design) => (
          <li key={design.id}>{design.title}</li>
        ))}
      </ul>
    </>
  );
}

function renderInbox() {
  const onOpen = vi.fn<(conversion: InboxConversion) => void>();
  render(
    <PrototypeStoreProvider>
      <Inbox onOpen={onOpen} />
    </PrototypeStoreProvider>,
  );
  return onOpen;
}

const click = (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }));
};

describe('Inbox conversion', () => {
  it.each([
    { target: 'task', phrase: 'a task', list: 'Tasks', place: 'Prototype Refactor', open: 'Open board' },
    { target: 'note', phrase: 'a note', list: 'Notes', place: 'Projects/Nightdokk', open: 'Open note' },
    { target: 'issue', phrase: 'an issue', list: 'Issues', place: 'Nightdokk', open: 'Open issues' },
    { target: 'idea', phrase: 'a design idea', list: 'Designs', place: 'Nightdokk', open: 'Open idea' },
  ])('turns an item into $phrase, says where it landed, and opens it', ({ target, phrase, list, place, open }) => {
    const onOpen = renderInbox();
    const convertName = `Turn "${TEXT}" into ${phrase}`;
    click(convertName);

    expect(screen.queryByRole('button', { name: convertName })).not.toBeInTheDocument();
    expect(screen.getByRole('list', { name: list })).toHaveTextContent(TEXT);
    expect(screen.getByRole('status')).toHaveTextContent(`“${TEXT}” is now ${phrase}`);
    expect(screen.getByRole('status')).toHaveTextContent(place);

    click(open);
    expect(onOpen).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ target, text: TEXT }));
  });

  it('puts an item back at its place when the user undoes the idea', () => {
    renderInbox();
    const items = () => screen.getAllByRole('button', { name: /into a design idea$/ }).map((button) => button.getAttribute('aria-label'));
    const before = items();
    click(`Turn "${TEXT}" into a design idea`);
    expect(items()).toHaveLength(before.length - 1);
    click('Undo');

    expect(items()).toEqual(before);
    expect(screen.getByRole('list', { name: 'Designs' })).not.toHaveTextContent(TEXT);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('shows no message or buttons before a conversion and after dismissing', () => {
    renderInbox();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    expect(screen.queryByRole('button', { name: 'Dismiss message' })).not.toBeInTheDocument();

    click(`Turn "${TEXT}" into a note`);
    click('Dismiss message');

    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    expect(screen.queryByRole('button', { name: 'Open note' })).not.toBeInTheDocument();
  });

  it('forgets the message once the user leaves the inbox', () => {
    renderInbox();
    click(`Turn "${TEXT}" into a task`);
    click('Toggle inbox');
    click('Toggle inbox');

    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });
});
