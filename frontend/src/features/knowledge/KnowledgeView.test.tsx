import { useState, type ReactNode } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { INITIAL_NOTES } from '@/mocks/mockData';
import { PrototypeStoreProvider } from '@/prototype/store';
import { ReadingModeProvider, useReadingModeState } from '@/features/focus-mode/readingMode';
import { KnowledgeView } from './KnowledgeView';

function Frame({ children }: { children: ReactNode }) {
  return <ReadingModeProvider value={useReadingModeState('knowledge')}>{children}</ReadingModeProvider>;
}

function Harness({ initialNoteId = null, onSelect }: { initialNoteId?: string | null; onSelect?: (id: string) => void }) {
  const [noteId, setNoteId] = useState<string | null>(initialNoteId);
  const select = (id: string) => {
    onSelect?.(id);
    setNoteId(id);
  };
  return (
    <PrototypeStoreProvider>
      <Frame>
        <KnowledgeView noteId={noteId} onSelectNote={select} onOpenRun={() => {}} />
      </Frame>
    </PrototypeStoreProvider>
  );
}

const notePage = () => screen.getByRole('region', { name: 'Note page' });
const vault = () => screen.getByRole('navigation', { name: 'Knowledge contents' });

describe('KnowledgeView', () => {
  it('ends the note with the Obsidian link and keeps the attached runs outside it', () => {
    render(<Harness initialNoteId="note-5" />);
    const article = screen.getByRole('article');
    const attachments = screen.getByRole('complementary', { name: 'Attached to this note' });
    expect(within(article).getByRole('link', { name: 'Open note in Obsidian' })).toBeVisible();
    expect(within(article).queryByRole('heading', { name: 'Runs' })).toBeNull();
    expect(within(attachments).getByRole('heading', { name: 'Runs' })).toBeVisible();
    expect(Boolean(article.compareDocumentPosition(attachments) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
  });

  it("shows the vault's folders as a tree, without the ones that start with _, with the open note's folder open", () => {
    render(<Harness initialNoteId="note-5" />);
    const folders = within(vault())
      .getAllByRole('button', { expanded: false })
      .map((button) => button.textContent);
    expect(folders).toEqual(['Discovery', 'Notes', 'Projects']);
    expect(within(vault()).getByRole('button', { name: 'Dictionary', expanded: true })).toBeInTheDocument();
    expect(within(vault()).getByRole('button', { name: 'Hill climbing' })).toHaveAttribute('aria-current', 'true');
    expect(within(vault()).queryByText('_templates')).toBeNull();

    fireEvent.click(within(vault()).getByRole('button', { name: 'Notes' }));
    expect(within(vault()).getByRole('button', { name: "How I review an agent's pull request" })).toBeInTheDocument();
  });

  it('opens the latest note when none is chosen', () => {
    INITIAL_NOTES.reverse();
    onTestFinished(() => void INITIAL_NOTES.reverse());
    render(<Harness />);
    expect(screen.getByRole('article', { name: 'Give your agent a goal, and let it be creative' })).toBeInTheDocument();
    expect(vault()).toBeInTheDocument();
  });

  it('turns Expand into Collapse while the page frame is in reading mode, and keeps the open note', () => {
    render(<Harness initialNoteId="note-5" />);
    fireEvent.click(within(notePage()).getByRole('button', { name: 'Expand' }));
    expect(screen.queryByRole('button', { name: 'Expand' })).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Collapse' })).not.toHaveLength(0);
    expect(screen.getByRole('article', { name: 'Hill climbing' })).toBeInTheDocument();
    expect(vault()).toBeInTheDocument();
    fireEvent.click(within(notePage()).getByRole('button', { name: 'Collapse' }));
    expect(screen.getAllByRole('button', { name: 'Expand' })).not.toHaveLength(0);
  });

  it('takes turns between the contents and the note, for phones', () => {
    render(<Harness />);
    const book = screen.getByRole('region', { name: 'Contents' }).parentElement as HTMLElement;
    expect(book).toHaveAttribute('data-pane', 'tree');
    fireEvent.click(within(vault()).getByRole('button', { name: 'Context engineering for coding agents' }));
    expect(book).toHaveAttribute('data-pane', 'note');
    fireEvent.click(screen.getByRole('button', { name: 'Contents' }));
    expect(book).toHaveAttribute('data-pane', 'tree');
  });

  it('searches by title and by tag:name, and a click on a tag puts it in the search', () => {
    render(<Harness initialNoteId="note-3" />);
    const search = within(vault()).getByRole('searchbox', { name: 'Search notes' });
    fireEvent.change(search, { target: { value: 'harness' } });
    expect(within(vault()).getByRole('status')).toHaveTextContent('1 note');

    fireEvent.click(screen.getByRole('button', { name: 'Notes with agentic-workflows' }));
    expect(search).toHaveValue('tag:agentic-workflows');
    expect(within(vault()).getByRole('status')).toHaveTextContent('2 notes');
    expect(
      within(within(vault()).getByRole('list', { name: 'Search results' }))
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Give your agent a goal, and let it be creativeDiscovery', 'Context engineering for coding agentsDiscovery']);
  });

  it('opens another note from a [[link]] in the text, as Obsidian does', () => {
    const onSelect = vi.fn();
    render(<Harness initialNoteId="note-5" onSelect={onSelect} />);
    fireEvent.click(screen.getByRole('link', { name: 'Give your agent a goal, and let it be creative' }));
    expect(onSelect).toHaveBeenCalledExactlyOnceWith('note-3');
    expect(screen.getByRole('article', { name: 'Give your agent a goal, and let it be creative' })).toBeInTheDocument();
  });

  it("adds and removes tags in the note's tags property", () => {
    render(<Harness initialNoteId="note-6" />);
    const tags = screen.getByRole('list', { name: 'Tags of Agent harness' });
    fireEvent.click(within(tags).getByRole('button', { name: 'Add tag' }));
    const input = within(tags).getByRole('textbox', { name: 'New tag' });
    fireEvent.change(input, { target: { value: '#Agent Loops' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(within(tags).getByRole('button', { name: 'Notes with agent-loops' })).toBeInTheDocument();

    fireEvent.click(within(tags).getByRole('button', { name: 'Remove tag ai-terms' }));
    expect(within(tags).queryByRole('button', { name: 'Notes with ai-terms' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Properties/ }));
    expect(within(screen.getByRole('region', { name: 'Properties' })).getByText('agent-loops')).toBeInTheDocument();
  });

  it('renders the body after the front matter as Markdown', () => {
    render(<Harness initialNoteId="note-1" />);
    const detail = screen.getByRole('article', { name: 'Feature-Flag Boundaries for Prototype UI' });
    expect(within(detail).getByText('Projects/Nightdokk/feature-flag-boundaries.md')).toBeInTheDocument();
    expect(within(detail).getByRole('heading', { name: 'Feature-Flag Boundaries' })).toBeInTheDocument();
  });

  it('opens a new note', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'New note' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Retry budgets' } });
    fireEvent.submit(within(dialog).getByRole('textbox'));
    expect(screen.getByRole('article', { name: 'Retry budgets' })).toBeInTheDocument();
  });
});
