import { ArrowLeft, Maximize2, Minimize2 } from 'lucide-react';
import { useCallback, useState, type ReactNode } from 'react';
import { ProjectLabel } from '@/features/projects/ProjectLabel';

import type { KnowledgeNote } from '@/domain/types';
import { formatNoteDate, isShownNote, noteDate, noteTags } from '@/domain/vault';
import { NOTE_LINK, linkWikiLinks, resolveLink, tagQuery } from '@/domain/vaultSearch';
import { Button, cx, EmptyState, focusRing, Markdown, PageHeader, Panel, type RenderLink, useMediaQuery } from '@/ui';
import { useReadingMode } from '@/features/focus-mode/readingMode';
import { NoteEnd } from '@/features/obsidian-notes/NoteActions';
import { NoteAttachments } from '@/features/obsidian-notes/NoteAttachments';
import { VaultActions } from '@/features/obsidian-notes/VaultActions';
import { NoteTags } from '@/features/note-tags/NoteTags';
import { VaultTree } from '@/features/vault-tree/VaultTree';
import { Book } from './Book';
import { NotePropertiesBlock } from './NotePropertiesBlock';
import { useNotesStore } from '@/store/notes';
import { useProjectsStore } from '@/store/projects';

export interface KnowledgeViewProps {
  noteId: string | null;
  onSelectNote: (id: string) => void;
  onOpenRun: (runId: string) => void;
}

function NoteDates({ note }: { note: KnowledgeNote }) {
  const { created, updated } = note.properties;
  const parts = [
    typeof created === 'string' ? `Created ${formatNoteDate(created)}` : null,
    typeof updated === 'string' ? `Updated ${formatNoteDate(updated)}` : null,
  ].filter(Boolean);
  return parts.length > 0 ? <span className="text-style-caption">{parts.join(' · ')}</span> : null;
}

function useNoteLinks(notes: readonly KnowledgeNote[], onSelectNote: (id: string) => void): RenderLink {
  return useCallback(
    (href: string, children: ReactNode) => {
      if (!href.startsWith(NOTE_LINK)) return undefined;
      const target = resolveLink(decodeURIComponent(href.slice(NOTE_LINK.length)), notes);
      if (!target)
        return (
          <span title="No note with this name yet" className="text-text-faint underline decoration-dashed">
            {children}
          </span>
        );
      return (
        <a
          href={href}
          className={cx('text-accent underline decoration-accent/40 underline-offset-2 hover:decoration-accent', focusRing)}
          onClick={(event) => {
            event.preventDefault();
            onSelectNote(target.id);
          }}>
          {children}
        </a>
      );
    },
    [notes, onSelectNote],
  );
}

function NoteArticle({
  note,
  notes,
  onSelectNote,
  onOpenTag,
  onOpenRun,
}: {
  note: KnowledgeNote;
  notes: readonly KnowledgeNote[];
  onSelectNote: (id: string) => void;
  onOpenTag: (tag: string) => void;
  onOpenRun: (runId: string) => void;
}) {
  const { setNoteTags } = useNotesStore();
  const renderLink = useNoteLinks(notes, onSelectNote);
  return (
    <>
      <article aria-label={note.title}>
        <div className="book-title" aria-hidden>
          Quill’s field notes
        </div>
        <header className="space-y-2.5 border-b border-divider pr-10 pb-4">
          <h2 className="text-style-title wrap-anywhere">{note.title}</h2>
          <NoteTags
            noteTitle={note.title}
            tags={noteTags(note.properties)}
            onOpenTag={onOpenTag}
            onChange={(tags) => setNoteTags(note.id, tags)}
          />
          <div className="flex flex-wrap items-center gap-2.5">
            {note.projectId ? <ProjectLabel projectId={note.projectId} /> : null}
            <NoteDates note={note} />
          </div>
          <NotePropertiesBlock key={note.id} properties={note.properties} />
        </header>
        <div className="max-w-prose pt-5 text-style-body">
          <Markdown renderLink={renderLink}>{linkWikiLinks(note.body)}</Markdown>
        </div>
        <p className="mt-4 text-style-code wrap-anywhere text-text-muted">{note.path}</p>
        <NoteEnd note={note} />
      </article>
      <NoteAttachments key={note.id} note={note} onOpenRun={onOpenRun} />
    </>
  );
}

function openNote(notes: readonly KnowledgeNote[], noteId: string | null): KnowledgeNote | null {
  const latest = [...notes].sort((a, b) => (noteDate(b.properties) ?? '').localeCompare(noteDate(a.properties) ?? ''))[0];
  return notes.find((note) => note.id === noteId) ?? latest ?? null;
}

function ReadingToggle({ className }: { className: string }) {
  const { reading, setReading } = useReadingMode();
  const label = reading ? 'Collapse' : 'Expand';
  const Icon = reading ? Minimize2 : Maximize2;
  return (
    <Button
      variant="ghost"
      aria-label={label}
      title={reading ? 'Collapse the book (Esc)' : 'Expand the book over the whole workspace'}
      onClick={() => setReading(!reading)}
      className={cx('book-expand px-1.5', className)}>
      <Icon size={17} aria-hidden />
    </Button>
  );
}

export function KnowledgeView({ noteId, onSelectNote, onOpenRun }: KnowledgeViewProps) {
  const { notes } = useNotesStore();
  const { isProjectVisible } = useProjectsStore();
  const [query, setQuery] = useState('');
  const [pane, setPane] = useState<'tree' | 'note'>(noteId ? 'note' : 'tree');
  const sideBySide = useMediaQuery('(min-width: 768px)');
  const [wasSideBySide, setWasSideBySide] = useState(sideBySide);
  if (sideBySide !== wasSideBySide) {
    setWasSideBySide(sideBySide);
    if (!sideBySide) setPane('note');
  }

  const shown = notes.filter((note) => isShownNote(note.path) && isProjectVisible(note.projectId));
  const selectedNote = openNote(shown, noteId);
  const openTag = (tag: string) => {
    setQuery(tagQuery(tag));
    setPane('tree');
  };
  const selectNote = (id: string) => {
    onSelectNote(id);
    setPane('note');
  };

  return (
    <section aria-label="Knowledge" className="flex h-full min-h-0 flex-col">
      <PageHeader
        title="Knowledge"
        actions={
          <VaultActions
            onCreated={(id) => {
              setQuery('');
              selectNote(id);
            }}
          />
        }
      />

      <Book
        pane={pane}
        contents={
          <Panel padding="none" className="book-contents" role="region" aria-label="Contents">
            <div className="book-title">Contents</div>
            <ReadingToggle className="" />
            <VaultTree
              label="Knowledge contents"
              noun="note"
              top="Knowledge"
              searchTitle="Words find titles; tag:name finds a tag"
              notes={shown}
              selectedId={selectedNote?.id ?? null}
              query={query}
              onQueryChange={setQuery}
              onSelectNote={selectNote}
            />
          </Panel>
        }
        page={
          <Panel className="book-page wrap-anywhere" padding="none" role="region" aria-label="Note page">
            <ReadingToggle className="absolute top-3 right-3 z-[1]" />
            <div className="book-leaf" tabIndex={0} aria-label="Note text" role="group">
              <Button variant="ghost" onClick={() => setPane('tree')} className="book-back -ml-2 mb-2 gap-1 px-2">
                <ArrowLeft size={16} aria-hidden />
                Contents
              </Button>
              {selectedNote === null ? (
                <EmptyState>The vault has no notes yet.</EmptyState>
              ) : (
                <NoteArticle note={selectedNote} notes={shown} onSelectNote={selectNote} onOpenTag={openTag} onOpenRun={onOpenRun} />
              )}
            </div>
          </Panel>
        }
      />
    </section>
  );
}
