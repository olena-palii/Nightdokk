import { Archive, ArchiveRestore, ChevronLeft, ChevronRight, List, Pin, PinOff, Plus, UserRoundPlus } from 'lucide-react';
import { useRef, useState } from 'react';
import type { Board } from '@/domain/types';
import { ActionMenu, Button, CountBadge, Input, Select, cx, focusRing, type ActionMenuItem } from '@/ui';
import { BoardEmoji } from '@/features/board-manager/BoardEmoji';
import { useBoardName } from '@/features/board-lists/useBoardName';
import { formatBoardNotificationTitle, type BoardNotificationCounts } from './boardNotifications';
import { useSelectedTabInView } from '@/features/board-strip/useSelectedTabInView';
import { navigateTabs, usePinnedBoards, useTabOverflow } from './useBoardTabs';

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
  const nameOf = useBoardName();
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
      <span className="flex items-center gap-1.5">
        {pinned && <Pin size={13} aria-hidden className="shrink-0 fill-current text-highlight-border" />}
        <BoardEmoji boardId={board.id} />
        <span>{nameOf(board)}</span>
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
  const nameOf = useBoardName();
  return (
    <div className="relative grid size-8 shrink-0 rounded-control place-items-center hover:bg-hover focus-within:ring-2 focus-within:ring-focus">
      <List size={16} aria-hidden />
      <div className="absolute inset-0 grid opacity-0">
        <Select
          aria-label="All boards"
          title="All boards"
          value={activeBoardId ?? ''}
          onChange={onSelect}
          options={boards.map((board) => ({ value: board.id, label: nameOf(board), icon: <BoardEmoji boardId={board.id} /> }))}
          className="h-full w-full"
        />
      </div>
    </div>
  );
}

function NewBoardForm({ onAdd, onClose }: { onAdd: (name: string) => void; onClose: () => void }) {
  const [draft, setDraft] = useState('');
  return (
    <form
      className="flex shrink-0 items-center gap-1.5 px-2 py-1"
      onSubmit={(event) => {
        event.preventDefault();
        const trimmed = draft.trim();
        if (!trimmed) return;
        onAdd(trimmed);
        onClose();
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
          onClose();
        }}
        className="w-36 py-1 text-style-caption"
      />
      <Button type="submit" size="sm" variant="primary" disabled={!draft.trim()}>
        Add
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={onClose}>
        Cancel
      </Button>
    </form>
  );
}

interface BoardMenuProps {
  pinned: boolean | null;
  archivedCount: number;
  showArchived: boolean;
  canArchive: boolean;
  onTogglePin: () => void;
  onCreate: () => void;
  onAddManager?: () => void;
  onArchive: () => void;
  onToggleArchived: () => void;
}

function BoardMenu(props: BoardMenuProps) {
  const { pinned, archivedCount, showArchived, canArchive, onTogglePin, onCreate, onAddManager, onArchive, onToggleArchived } = props;
  const items: ActionMenuItem[] = [
    ...(pinned === null
      ? []
      : [{ id: 'pin', label: pinned ? 'Unpin board' : 'Pin board', icon: pinned ? PinOff : Pin, onSelect: onTogglePin }]),
    { id: 'new', label: 'New board', icon: Plus, onSelect: onCreate },
    ...(onAddManager ? [{ id: 'manager', label: 'Add a manager', icon: UserRoundPlus, onSelect: onAddManager }] : []),
    ...(canArchive ? [{ id: 'archive', label: 'Archive board', icon: Archive, onSelect: onArchive }] : []),
    {
      id: 'archived',
      label: showArchived ? 'Hide archived boards' : 'Archived boards',
      icon: ArchiveRestore,
      count: archivedCount,
      onSelect: onToggleArchived,
    },
  ];
  return <ActionMenu label="Board actions" items={items} />;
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
  onAddManager,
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
  onAddManager?: () => void;
  onArchiveActive: () => void;
  onToggleArchived: () => void;
}) {
  const { pinnedIds, togglePin } = usePinnedBoards();
  const [creating, setCreating] = useState(false);
  const orderedBoards = [...boards].sort((a, b) => Number(pinnedIds.includes(b.id)) - Number(pinnedIds.includes(a.id)));
  const tabList = useRef<HTMLDivElement>(null);
  const { overflow, atStart, atEnd, updateEdges, scrollTabs } = useTabOverflow(tabList, boards);
  useSelectedTabInView(tabList, { activeBoardId, boards, overflow, pinnedIds });

  const pinnableId = orderedBoards.find((board) => board.id === activeBoardId)?.id;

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
        {creating ? <NewBoardForm onAdd={onAdd} onClose={() => setCreating(false)} /> : null}
        <BoardMenu
          pinned={pinnableId === undefined ? null : pinnedIds.includes(pinnableId)}
          archivedCount={archivedCount}
          showArchived={showArchived}
          canArchive={canArchiveActive}
          onTogglePin={() => pinnableId && togglePin(pinnableId)}
          onCreate={() => setCreating(true)}
          onAddManager={onAddManager}
          onArchive={onArchiveActive}
          onToggleArchived={onToggleArchived}
        />
      </div>
    </div>
  );
}
