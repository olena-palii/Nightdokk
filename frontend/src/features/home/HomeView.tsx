import { useId } from 'react';
import { useHomeStore } from '@/store/home';
import { Button, EmptyState, PageHeader, Panel, Portrait, cx, focusRing } from '@/ui';
import type { HomeItem, HomeTarget } from './homeLists';
import { useHomeLead } from './useHomeLead';
import { useHomeLists } from './useHomeLists';

export interface HomeViewProps {
  onOpen: (target: HomeTarget) => void;
}

const LISTS = [
  { key: 'needsYou', title: 'Needs you', tone: 'text-attention-text', empty: 'Nothing waits for you.' },
  { key: 'working', title: 'Working', tone: 'text-info-text', empty: 'Nothing is being worked on.' },
  { key: 'done', title: 'Done', tone: 'text-success-text', empty: 'Nothing new is done.' },
] as const;

export function HomeView({ onOpen }: HomeViewProps) {
  const { lead } = useHomeLead();
  const lists = useHomeLists(lead.projectId);
  const { takeOffHome } = useHomeStore();
  return (
    <section aria-label="Home">
      <PageHeader title="Home" />
      <div className="w-[max(min(100%,20rem),calc(100%-var(--docked-chat,0px)))] space-y-3">
        {LISTS.map(({ key, title, tone, empty }) => (
          <HomeList
            key={key}
            title={title}
            tone={tone}
            empty={empty}
            items={lists[key]}
            newOnes={key === 'done'}
            onOpen={onOpen}
            onGotIt={key === 'done' ? takeOffHome : undefined}
          />
        ))}
      </div>
    </section>
  );
}

function HomeList({
  title,
  tone,
  empty,
  items,
  newOnes,
  onOpen,
  onGotIt,
}: {
  title: string;
  tone: string;
  empty: string;
  items: readonly HomeItem[];
  newOnes: boolean;
  onOpen: HomeViewProps['onOpen'];
  onGotIt: ((id: string) => void) | undefined;
}) {
  const headingId = useId();
  const count = newOnes ? `${String(items.length)} new` : String(items.length);
  return (
    <section aria-labelledby={headingId}>
      <Panel padding="md">
        <h2 id={headingId} className={cx('text-style-heading', tone)}>
          {title} · {count}
        </h2>
        {items.length === 0 ? <EmptyState className="py-3">{empty}</EmptyState> : null}
        <ul>
          {items.map((item) => (
            <HomeRow key={item.id} item={item} onOpen={onOpen} onGotIt={onGotIt} />
          ))}
        </ul>
      </Panel>
    </section>
  );
}

function HomeRow({
  item: { id, title, manager, note, open, action },
  onOpen,
  onGotIt,
}: {
  item: HomeItem;
  onOpen: HomeViewProps['onOpen'];
  onGotIt: ((id: string) => void) | undefined;
}) {
  return (
    <li className="flex items-center justify-between gap-3 border-t border-divider py-2.5 first:mt-2 last:pb-0">
      <div className="min-w-0">
        <button
          type="button"
          onClick={() => onOpen(open)}
          className={cx('text-left text-style-body text-heading hover:underline', focusRing)}>
          {title}
        </button>
        <div className="flex items-center gap-1.5 text-style-caption">
          {manager ? <Portrait emoji={manager.emoji} small /> : null}
          <span>{manager ? manager.name : note}</span>
        </div>
      </div>
      {action ? (
        <Button size="sm" aria-label={`${action.label}: ${title}`} onClick={() => onOpen(action.target)}>
          {action.label}
        </Button>
      ) : null}
      {onGotIt ? (
        <Button size="sm" aria-label={`Got it: ${title}`} onClick={() => onGotIt(id)}>
          Got it
        </Button>
      ) : null}
    </li>
  );
}
