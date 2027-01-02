import { useCallback, useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { HomeDetail as Opened } from '@/domain/route';
import { SignedOutCompanies } from '@/features/accounts/SignedOutCompanies';
import { WaitingRunsNote } from '@/features/models/WaitingRunsNote';
import { SetupButton } from '@/features/agent-setup/SetupButton';
import { useReviewDraft } from '@/features/pr-problems/useReviewDraft';
import { PageHeader, cx, useMediaQuery, usePanelWidth } from '@/ui';
import { HomeDetail } from '@/features/home-detail/HomeDetail';
import type { HomeTarget, NeedsYouItem } from '@/features/home-lists/homeLists';
import { NEEDS_YOU_TITLE, NeedsYou, TaskList } from '@/features/home-lists/ListPanels';
import { MemoryTakenNote } from '@/features/memory-taken/MemoryTakenNote';
import { useHomeLists } from './useHomeLists';
import { ROOM_FOR_BOTH } from './homeRoom';
import { useHomeFocus } from './useHomeFocus';
import { useHomeLead } from './useHomeLead';

export interface HomeViewProps {
  detail?: Opened;
  onOpen: (target: HomeTarget) => void;
  onClose: () => void;
  onOpenSetup: (projectId: string) => void;
}

const PANE_GAP_PX = 12;

const paneRoom = (width: number | null) =>
  width === null ? `calc(50% + ${String(PANE_GAP_PX / 2)}px)` : `calc(min(100%, ${String(width)}px) + ${String(PANE_GAP_PX)}px)`;

const keyOf = (target: HomeTarget | Opened) => Object.values(target).join('/');

function usePageAround(element: HTMLElement | null, covered: boolean) {
  const page = element?.closest<HTMLElement>('.workspace-page') ?? element;
  useEffect(() => {
    const head = page?.querySelector<HTMLElement>('.page-head-slot');
    if (!head || !covered) return;
    head.inert = true;
    head.style.visibility = 'hidden';
    return () => {
      head.inert = false;
      head.style.visibility = '';
    };
  }, [page, covered]);
  return page;
}

function useOpening({
  scope,
  home,
  detail,
  needsYou,
  onOpen,
  onClose,
}: Pick<HomeViewProps, 'detail' | 'onOpen' | 'onClose'> & {
  scope: string;
  home: RefObject<HTMLElement | null>;
  needsYou: readonly NeedsYouItem[];
}) {
  const opened = detail ? keyOf(detail) : null;
  const openedAt = needsYou.findIndex(({ target }) => keyOf(target) === opened);
  const returnTo = useHomeFocus({ scope, home, detail: opened, waiting: needsYou, openedAt, fallback: NEEDS_YOU_TITLE, onClose });
  const open = (id: string, target: HomeTarget) => {
    if (target.kind !== 'task') returnTo(id);
    onOpen(target);
  };
  return open;
}

function useDetailPane({ detail, beside, onClose }: Pick<HomeViewProps, 'detail' | 'onClose'> & { beside: boolean }) {
  const element = useRef<HTMLElement>(null);
  const panel = usePanelWidth('nightdokk:home-panel', element);
  const review = useReviewDraft(detail?.kind === 'report' ? detail.runId : '');
  const size = beside ? { element, ...panel } : undefined;
  const split = Boolean(detail) && beside;
  return {
    split,
    style: split ? ({ '--docked-chat': paneRoom(panel.width) } as CSSProperties) : undefined,
    pane: detail ? <HomeDetail opened={detail} review={review} size={size} onClose={onClose} /> : null,
  };
}

export function HomeView({ detail, onOpen, onClose, onOpenSetup }: HomeViewProps) {
  const { lead } = useHomeLead();
  const { needsYou, done, working } = useHomeLists(lead);
  const beside = useMediaQuery(ROOM_FOR_BOTH);
  const home = useRef<HTMLElement>(null);
  const [element, setElement] = useState<HTMLElement | null>(null);
  const keep = useCallback((node: HTMLElement | null) => {
    home.current = node;
    if (node) setElement(node);
  }, []);
  const covered = Boolean(detail) && !beside;
  const page = usePageAround(element, covered);
  const open = useOpening({ scope: lead.id, home, detail, needsYou, onOpen, onClose });
  const { split, style, pane } = useDetailPane({ detail, beside, onClose });
  return (
    <section ref={keep} aria-label="Home">
      <PageHeader title="Home" actions={<SetupButton onClick={() => onOpenSetup(lead.projectId ?? '')} />} />
      <div className={cx(split && 'grid grid-cols-[minmax(0,1fr)] items-start *:[grid-area:1/1]')}>
        <div inert={covered} style={style} className="w-[max(min(100%,20rem),calc(100%-var(--docked-chat,0px)))] space-y-3">
          <MemoryTakenNote />
          <SignedOutCompanies />
          <WaitingRunsNote />
          <NeedsYou items={needsYou} onOpen={open} />
          <TaskList title="Done" tone="text-success-text" empty="Nothing new is done." groups={done} gotIt onOpen={open} />
          <TaskList title="Working" tone="text-info-text" empty="Nothing is being worked on." groups={working} onOpen={open} />
        </div>
        {beside || !page ? pane : createPortal(pane, page)}
      </div>
    </section>
  );
}
