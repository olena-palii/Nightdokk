import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { HomeDetail as Opened } from '@/domain/route';
import { useReviewDraft } from '@/features/pr-problems/useReviewDraft';
import { PageHeader, cx, useMediaQuery } from '@/ui';
import { HomeDetail } from '@/features/home-detail/HomeDetail';
import type { HomeTarget, NeedsYouItem } from '@/features/home-lists/homeLists';
import { NEEDS_YOU_TITLE, NeedsYou, TaskList } from '@/features/home-lists/ListPanels';
import { useHomeLists } from '@/features/home-lists/useHomeLists';
import { ROOM_FOR_BOTH } from './homeRoom';
import { useHomeFocus } from './useHomeFocus';
import { useHomeLead } from './useHomeLead';

export interface HomeViewProps {
  detail?: Opened;
  onOpen: (target: HomeTarget) => void;
  onClose: () => void;
}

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
    if (target.kind === 'report' || target.kind === 'questions') returnTo(id);
    onOpen(target);
  };
  return open;
}

export function HomeView({ detail, onOpen, onClose }: HomeViewProps) {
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
  const review = useReviewDraft(detail?.kind === 'report' ? detail.runId : '');
  const pane = detail ? <HomeDetail opened={detail} review={review} beside={beside} onClose={onClose} /> : null;
  const split = Boolean(detail) && beside;
  return (
    <section ref={keep} aria-label="Home">
      <PageHeader title="Home" />
      <div className={cx(split && 'flex items-start gap-3')}>
        <div
          inert={covered}
          className={cx('space-y-3', split ? 'min-w-0 flex-1 basis-0' : 'w-[max(min(100%,20rem),calc(100%-var(--docked-chat,0px)))]')}>
          <NeedsYou items={needsYou} onOpen={open} />
          <TaskList title="Done" tone="text-success-text" empty="Nothing new is done." groups={done} gotIt onOpen={open} />
          <TaskList title="Working" tone="text-info-text" empty="Nothing is being worked on." groups={working} onOpen={open} />
        </div>
        {beside || !page ? pane : createPortal(pane, page)}
      </div>
    </section>
  );
}
