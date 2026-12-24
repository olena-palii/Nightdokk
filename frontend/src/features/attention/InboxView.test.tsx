import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import { InboxView } from './InboxView';

describe('InboxView', () => {
  it('renders Inbox as its own page without run tabs and dismisses an item', () => {
    render(
      <PrototypeStoreProvider>
        <InboxView onOpenConversion={() => {}} />
      </PrototypeStoreProvider>,
    );
    expect(screen.queryByRole('tab', { name: /Requests/i })).not.toBeInTheDocument();

    const itemText = 'Add keyboard shortcut (Cmd+K) for quick feature-flag toggle in dev mode';
    expect(screen.getByText(itemText)).toBeInTheDocument();

    const card = screen.getByText(itemText).closest<HTMLElement>('.postcard');
    if (!card) throw new Error('Expected the item card');
    fireEvent.click(within(card).getByRole('button', { name: 'Dismiss' }));

    expect(screen.queryByText(itemText)).not.toBeInTheDocument();
  });
});
