import { ChevronLeft, ChevronRight, List, Pin } from 'lucide-react';
import { useRef, useState } from 'react';
import type { Board } from '@/domain/types';
import { Button, CountBadge, Input, Select, cx, focusRing } from '@/ui';
import { BoardEmoji } from '@/features/board-manager/BoardEmoji';
import { formatBoardNotificationTitle, type BoardNotificationCounts } from './boardNotifications';
import { navigateTabs, usePinnedBoards, useSelectedTabInView, useTabOverflow } from './useBoardTabs';

function BoardTab({
  board,
  selected,
  pinned,
  counts,
  onSelect,
}: {
  board: Board;
  selected: boolean;
  pinned: boolean;
  counts: BoardNotificationCounts | undefined;
  onSelect: (id: string) => void;
}) {
  const waitingTotal = counts?.total ?? 0;
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      tabIndex={selected ? 0 : -1}
      onClick={() => onSelect(board.id)}
      className={cx(
        'relative shrink-0 cursor-pointer border-b-(length:--token-tab-line) rounded-t-tab px-tab-x pt-tab-top pb-tab-bottom text-style-label whitespace-nowrap transition-colors',
        selected
          ? 'tab-selected font-semibold text-heading'
          : 'border-transparent text-text-secondary hover:border-border-strong hover:text-heading',
        focusRing,
      )}>
      <span className="inline-flex items-center gap-1.5">
        {pinned && <Pin size={12} aria-hidden />}
        <BoardEmoji boardId={board.id} />
        <span>{board.name}</span>
        {counts && waitingTotal > 0 ? <CountBadge count={waitingTotal} ariaHidden title={formatBoardNotificationTitle(counts)} /> : null}
      </span>
    </button>
  );
}

function AllBoardsSelect({
  boards,
  activeBoardId,
  onSelect,
}: {
  boards: Board[];
  activeBoardId: string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <div className="relative grid size-8 shrink-0 rounded-control place-items-center hover:bg-hover focus-within:ring-2 focus-within:ring-focus">
      <List size={16} aria-hidden />
      <div className="absolute inset-0 grid opacity-0">
        <Select
          aria-label="All boards"
          title="All boards"
          value={activeBoardId ?? ''}
          onChange={onSelect}
          options={boards.map(({ id, name }) => ({ value: id, label: name, icon: <BoardEmoji boardId={id} /> }))}
          className="h-full w-full"
        />
      </div>
    </div>
  );
}

function PinButton({ pinned, onToggle }: { pinned: boolean; onToggle: () => void }) {
  const label = pinned ? 'Unpin current board' : 'Pin current board';
  return (
    <Button size="sm" variant="ghost" aria-label={label} title={label} aria-pressed={pinned} onClick={onToggle}>
      <Pin size={14} fill={pinned ? 'currentColor' : 'none'} aria-hidden />
    </Button>
  );
}

function NewBoardForm({ onAdd }: { onAdd: (name: string) => void }) {
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState('');
  const cancel = () => {
    setCreating(false);
    setDraft('');
  };

  if (!creating) {
    return (
      <Button size="sm" variant="ghost" aria-label="New board" title="New board" onClick={() => setCreating(true)}>
        +
      </Button>
    );
  }
  return (
    <form
      className="flex shrink-0 items-center gap-1.5 px-2 py-1"
      onSubmit={(event) => {
        event.preventDefault();
        const trimmed = draft.trim();
        if (!trimmed) return;
        onAdd(trimmed);
        setDraft('');
        setCreating(false);
      }}>
      <Input
        aria-label="New board name"
        placeholder="Board name…"
        value={draft}
        autoFocus
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return;
          event.preventDefault();
          cancel();
        }}
        className="w-36 py-1 text-style-caption"
      />
      <Button type="submit" size="sm" variant="primary" disabled={!draft.trim()}>
        Add
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={cancel}>
        Cancel
      </Button>
    </form>
  );
}

export function BoardTabsBar({
  boards,
  activeBoardId,
  archivedCount,
  showArchived,
  canArchiveActive,
  notifications,
  onSelect,
  onAdd,
  onArchiveActive,
  onToggleArchived,
}: {
  boards: Board[];
  activeBoardId: string | null;
  archivedCount: number;
  showArchived: boolean;
  canArchiveActive: boolean;
  notifications: Record<string, BoardNotificationCounts>;
  onSelect: (id: string) => void;
  onAdd: (name: string) => void;
  onArchiveActive: () => void;
  onToggleArchived: () => void;
}) {
  const { pinnedIds, togglePin } = usePinnedBoards();
  const orderedBoards = [...boards].sort((a, b) => Number(pinnedIds.includes(b.id)) - Number(pinnedIds.includes(a.id)));
  const tabList = useRef<HTMLDivElement>(null);
  const { overflow, atStart, atEnd, updateEdges, scrollTabs } = useTabOverflow(tabList, boards);
  useSelectedTabInView(tabList, { activeBoardId, boards, overflow, pinnedIds });

  const activeIsPinned = activeBoardId !== null && pinnedIds.includes(activeBoardId);
  const activeIsDisplayed = orderedBoards.some((board) => board.id === activeBoardId);

  return (
    <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1 border-b border-divider pointer-coarse:gap-y-2">
      <div className="flex min-w-[min(100%,20rem)] max-w-full flex-1 items-center gap-1 overflow-hidden">
        {overflow && (
          <Button size="sm" variant="ghost" disabled={atStart} aria-label="Scroll boards left" onClick={() => scrollTabs(-1)}>
            <ChevronLeft size={16} aria-hidden />
          </Button>
        )}
        <div
          ref={tabList}
          role="tablist"
          aria-label="Boards"
          onKeyDown={(event) =>
            navigateTabs(
              event,
              orderedBoards.findIndex((board) => board.id === activeBoardId),
              orderedBoards.length,
            )
          }
          onScroll={(event) => updateEdges(event.currentTarget)}
          className="flex min-w-0 flex-1 items-center gap-5 overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {orderedBoards.map((board) => (
            <BoardTab
              key={board.id}
              board={board}
              selected={board.id === activeBoardId}
              pinned={pinnedIds.includes(board.id)}
              counts={notifications[board.id]}
              onSelect={onSelect}
            />
          ))}
        </div>

        {overflow && (
          <Button size="sm" variant="ghost" disabled={atEnd} aria-label="Scroll boards right" onClick={() => scrollTabs(1)}>
            <ChevronRight size={16} aria-hidden />
          </Button>
        )}
        {overflow && <AllBoardsSelect boards={orderedBoards} activeBoardId={activeBoardId} onSelect={onSelect} />}
      </div>
      <div className="ml-auto flex max-w-full shrink-0 flex-wrap items-center justify-end gap-1.5 pb-1 pl-2">
        {activeIsDisplayed && activeBoardId && <PinButton pinned={activeIsPinned} onToggle={() => togglePin(activeBoardId)} />}
        <NewBoardForm onAdd={onAdd} />
        {canArchiveActive ? (
          <Button size="sm" variant="secondary" onClick={onArchiveActive}>
            Archive
          </Button>
        ) : null}
        <Button size="sm" variant={showArchived ? 'primary' : 'secondary'} aria-expanded={showArchived} onClick={onToggleArchived}>
          Archived ({archivedCount})
        </Button>
      </div>
    </div>
  );
}
