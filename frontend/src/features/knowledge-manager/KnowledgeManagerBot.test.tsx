import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import { KnowledgeManagerBot } from './KnowledgeManagerBot';

function renderBot(activeNoteId: string | null) {
  render(
    <PrototypeStoreProvider>
      <KnowledgeManagerBot activeNoteId={activeNoteId} defaultOpen />
    </PrototypeStoreProvider>,
  );
  return screen.getByRole('log', { name: 'Conversation' });
}

describe('KnowledgeManagerBot', () => {
  it('keeps the conversation after you leave the page and come back', () => {
    const { rerender } = render(
      <PrototypeStoreProvider>
        <KnowledgeManagerBot activeNoteId="note-3" defaultOpen />
      </PrototypeStoreProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Summarize' }));
    rerender(<PrototypeStoreProvider>{null}</PrototypeStoreProvider>);
    rerender(
      <PrototypeStoreProvider>
        <KnowledgeManagerBot activeNoteId="note-3" defaultOpen />
      </PrototypeStoreProvider>,
    );
    expect(screen.getByRole('log', { name: 'Conversation' })).toHaveTextContent('Give the agent a measurable goal');
  });

  it('takes the open note as its context and summarizes it', () => {
    const log = renderBot('note-5');
    expect(screen.getByRole('dialog', { name: 'Quill · Knowledge Manager' })).toHaveTextContent('Hill climbing');
    fireEvent.click(screen.getByRole('button', { name: 'Summarize' }));
    expect(within(log).getByText(/Improving a system step by step against a fixed score/)).toBeInTheDocument();
    expect(log).toHaveTextContent('Say yes to confirm');
    expect(within(log).getByText('yes').tagName).toBe('STRONG');
  });

  it('suggests links to notes that share a tag, and Dictionary terms the note mentions', () => {
    const log = renderBot('note-3');
    fireEvent.click(screen.getByRole('button', { name: 'Suggest links' }));
    expect(log).toHaveTextContent('[[Hill climbing]] · Dictionary');
    expect(log).toHaveTextContent('[[Context engineering for coding agents]] · Discovery');
    expect(log).toHaveTextContent('I add them only when you confirm.');
  });

  it('says what it is for, what it does after you confirm, and what it never does', () => {
    const log = renderBot(null);
    fireEvent.click(screen.getByRole('button', { name: 'What can you do?' }));
    expect(log).toHaveTextContent('Keeps your Obsidian vault connected');
    expect(log).toHaveTextContent('Creating a Dictionary entry');
    expect(log).toHaveTextContent('Deleting a note');
  });

  it('drafts a Dictionary entry instead of writing it', () => {
    const log = renderBot('note-3');
    const input = screen.getByRole('textbox', { name: 'Ask Quill · Knowledge Manager' });
    fireEvent.change(input, { target: { value: 'dictionary: scorecard' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(log).toHaveTextContent('Draft for Dictionary/scorecard.md');
  });
});
