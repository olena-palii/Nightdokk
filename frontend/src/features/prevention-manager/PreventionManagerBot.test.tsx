import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { askSuggested } from '@/test/askSuggested';
import { PrototypeStoreProvider } from '@/prototype/store';
import { useExperimentsStore } from '@/store/experiments';
import { PreventionManagerBot } from './PreventionManagerBot';

function Measures() {
  const added = useExperimentsStore().experiments.filter((item) => item.title === 'Enforce contrast check');
  return <output aria-label="Added measures">{added.map((item) => item.issueTags.join()).join()}</output>;
}

describe('PreventionManagerBot', () =>
  it('summarizes recurring tags and adds a prevention measure via chat', () => {
    render(
      <PrototypeStoreProvider>
        <PreventionManagerBot />
        <Measures />
      </PrototypeStoreProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Open Statement import · Manager' }));
    expect(screen.getByRole('dialog', { name: 'Statement import · Manager' })).toBeInTheDocument();

    askSuggested('Top recurring');
    expect(screen.getByText(/Recurring tags needing stronger prevention:/)).toHaveTextContent(/: contrast, ui-tokens\.$/);

    const input = screen.getByLabelText('Ask Statement import · Manager');
    fireEvent.change(input, {
      target: { value: 'add measure: Enforce contrast check | tag: contrast' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(screen.getByText(/Added prevention measure "Enforce contrast check" targeting "contrast"/)).toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Added measures' })).toHaveTextContent(/^contrast$/);
  }));
