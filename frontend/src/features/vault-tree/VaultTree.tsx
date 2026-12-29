import { ChevronRight, FileText, Search, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { foldersOf, searchNotes, vaultTree, type VaultEntry, type VaultFolder } from '@/domain/vaultSearch';
import { cx, focusRing, Input } from '@/ui';

export interface VaultTreeProps {
  label: string;
  noun: string;
  top: string;
  searchTitle: string;
  markOf?: (id: string) => ReactNode;
  startsOpen?: (note: VaultEntry) => boolean;
  notes: readonly VaultEntry[];
  selectedId: string | null;
  query: string;
  onQueryChange: (query: string) => void;
  onSelectNote: (id: string) => void;
}

const rowClass = (active: boolean) =>
  cx(
    'flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-control py-2 pr-2 text-left text-style-label transition-colors',
    active ? 'bg-highlight text-on-highlight font-semibold' : 'text-text-secondary hover:bg-hover hover:text-heading',
    focusRing,
  );
const indent = (depth: number) => ({ paddingLeft: `${String(0.5 + depth * 1)}rem` });

function NoteRow({
  note,
  depth,
  active,
  detail,
  mark,
  onSelect,
}: {
  note: VaultEntry;
  depth: number;
  active: boolean;
  detail?: string;
  mark?: ReactNode;
  onSelect: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        aria-current={active ? 'true' : undefined}
        title={note.title}
        onClick={onSelect}
        className={rowClass(active)}
        style={indent(depth)}>
        <FileText size={16} strokeWidth={1.8} aria-hidden className="shrink-0" />
        <span className="min-w-0">
          <span className="block truncate">{note.title}</span>
          {detail ? <span className="block truncate text-style-caption text-text-muted">{detail}</span> : null}
        </span>
        {mark ? <span className="ml-auto shrink-0">{mark}</span> : null}
      </button>
    </li>
  );
}

function FolderRows({
  folder,
  depth,
  open,
  onToggle,
  selectedId,
  markOf,
  onSelectNote,
}: {
  folder: VaultFolder<VaultEntry>;
  depth: number;
  open: ReadonlySet<string>;
  onToggle: (path: string) => void;
  selectedId: string | null;
  markOf?: (id: string) => ReactNode;
  onSelectNote: (id: string) => void;
}) {
  return (
    <>
      {folder.folders.map((child) => {
        const expanded = open.has(child.path);
        return (
          <li key={child.path}>
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => onToggle(child.path)}
              className={cx(rowClass(false), 'font-medium text-heading')}
              style={indent(depth)}>
              <ChevronRight
                size={16}
                strokeWidth={1.8}
                aria-hidden
                className={cx('shrink-0 transition-transform', expanded && 'rotate-90')}
              />
              <span className="truncate">{child.name}</span>
            </button>
            {expanded && (
              <ul aria-label={child.name} className="mt-0.5 space-y-0.5">
                <FolderRows
                  folder={child}
                  depth={depth + 1}
                  open={open}
                  onToggle={onToggle}
                  selectedId={selectedId}
                  markOf={markOf}
                  onSelectNote={onSelectNote}
                />
              </ul>
            )}
          </li>
        );
      })}
      {folder.notes.map((note) => (
        <NoteRow
          key={note.id}
          note={note}
          depth={depth}
          active={note.id === selectedId}
          mark={markOf?.(note.id)}
          onSelect={() => onSelectNote(note.id)}
        />
      ))}
    </>
  );
}

export function VaultTree({
  label,
  noun,
  top,
  searchTitle,
  markOf,
  startsOpen = () => false,
  notes,
  selectedId,
  query,
  onQueryChange,
  onSelectNote,
}: VaultTreeProps) {
  const selected = notes.find((note) => note.id === selectedId);
  const [open, setOpen] = useState<Set<string>>(
    () => new Set(notes.filter((note) => note === selected || startsOpen(note)).flatMap(({ path }) => foldersOf(path))),
  );
  const [revealed, setRevealed] = useState(selected?.path);
  if (selected && selected.path !== revealed) {
    setRevealed(selected.path);
    setOpen((current) => new Set([...current, ...foldersOf(selected.path)]));
  }
  const toggle = (path: string) =>
    setOpen((current) => {
      const next = new Set(current);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  const results = query.trim() ? searchNotes(notes, query) : null;

  return (
    <nav aria-label={label} className="flex min-h-0 flex-col gap-3">
      <div className="relative">
        <Search
          size={16}
          strokeWidth={1.8}
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-text-muted"
        />
        <Input
          type="search"
          aria-label={`Search ${noun}s`}
          placeholder="Search"
          title={searchTitle}
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          className="w-full py-2! pl-8 pr-8 [&::-webkit-search-cancel-button]:hidden"
        />
        {query && (
          <button
            type="button"
            aria-label="Clear the search"
            onClick={() => onQueryChange('')}
            className={cx(
              'absolute top-1/2 right-1.5 -translate-y-1/2 cursor-pointer p-1 rounded-control text-text-muted hover:bg-hover hover:text-heading',
              focusRing,
            )}>
            <X size={14} strokeWidth={2} aria-hidden />
          </button>
        )}
      </div>
      {results ? (
        <>
          <p role="status" className="px-2 text-style-caption">
            {results.length} {results.length === 1 ? noun : `${noun}s`}
          </p>
          <ul aria-label="Search results" className="min-h-0 space-y-0.5 overflow-y-auto">
            {results.map((note) => (
              <NoteRow
                key={note.id}
                note={note}
                depth={0}
                active={note.id === selectedId}
                mark={markOf?.(note.id)}
                detail={foldersOf(note.path).at(-1) ?? top}
                onSelect={() => onSelectNote(note.id)}
              />
            ))}
          </ul>
        </>
      ) : (
        <ul aria-label="Folders" className="min-h-0 space-y-0.5 overflow-y-auto">
          <FolderRows
            folder={vaultTree(notes)}
            depth={0}
            open={open}
            onToggle={toggle}
            selectedId={selectedId}
            markOf={markOf}
            onSelectNote={onSelectNote}
          />
        </ul>
      )}
    </nav>
  );
}
