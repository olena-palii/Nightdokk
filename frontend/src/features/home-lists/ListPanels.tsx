import { ChevronRight, CircleQuestionMark, ClipboardCheck, FileText } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { countedQuestions } from '@/features/design-questions/askers';
import { StateIcon } from '@/features/row-parts/StateIcon';
import { useHomeStore } from '@/store/home';
import { Button, EmptyState, Panel, Portrait, cx, focusRing } from '@/ui';
import { STANDINGS } from '@/features/home-standing/standing';
import { type HomeTarget, type ManagerTasks, type NeedsYouItem } from './homeLists';

export const NEEDS_YOU_TITLE = 'needs-you';

const KINDS = {
  design: { Icon: FileText, button: 'Read' },
  questions: { Icon: CircleQuestionMark, button: 'Answer' },
  result: { Icon: ClipboardCheck, button: 'See result' },
} as const;

function wordOf({ kind, manager, asked, checking }: NeedsYouItem): string {
  if (kind === 'design') return asked ? `Design, ${countedQuestions(asked.count)}` : 'Design';
  if (kind === 'result') return checking ? 'Manager is checking' : 'Finished, waits for your approval';
  return manager.questions.length === 1 ? 'Question' : 'Questions';
}

const countOf = (groups: readonly ManagerTasks[]) => groups.reduce((sum, { tasks }) => sum + tasks.length, 0);

type Open = (id: string, target: HomeTarget) => void;

function ListPanel({
  heading,
  tone,
  empty,
  row,
  children,
}: {
  heading: string;
  tone: string;
  empty: string | null;
  row?: string;
  children: ReactNode;
}) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId}>
      <Panel padding="md">
        <h2 id={headingId} data-home-row={row} tabIndex={row ? -1 : undefined} className={cx('text-style-heading', tone, row && focusRing)}>
          {heading}
        </h2>
        {empty ? <EmptyState className="py-3">{empty}</EmptyState> : null}
        <ul className="mt-2">{children}</ul>
      </Panel>
    </section>
  );
}

const ROW = 'flex items-center justify-between gap-3';
const DIVIDED = 'border-t border-divider py-2.5 last:pb-0';

export function NeedsYou({ items, onOpen }: { items: readonly NeedsYouItem[]; onOpen: Open }) {
  return (
    <ListPanel
      heading={`Needs you · ${String(items.filter(({ checking }) => !checking).length)}`}
      tone="text-attention-text"
      empty={items.length === 0 ? 'Nothing waits for you.' : null}
      row={NEEDS_YOU_TITLE}>
      {items.map((item) => {
        const { Icon } = KINDS[item.kind];
        const button = item.asked ? 'Answer' : KINDS[item.kind].button;
        const name = item.kind === 'questions' ? `${item.title} of ${item.manager.name}` : item.title;
        return (
          <li key={item.id} data-home-row={item.id} className={cx(ROW, DIVIDED)}>
            <div className="flex min-w-0 items-center gap-3">
              <Icon size={18} aria-hidden className="shrink-0 text-text-muted" />
              <div className="min-w-0 [overflow-wrap:anywhere]">
                <p className="text-style-body text-heading">{item.title}</p>
                <p className="flex flex-wrap items-center gap-x-1.5 text-style-caption">
                  <span>{wordOf(item)} ·</span>
                  {(item.asked?.by ?? [item.manager]).map(({ id, emoji, name: who }) => (
                    <span key={id} className="inline-flex items-center gap-1.5">
                      <Portrait emoji={emoji} small />
                      {who}
                    </span>
                  ))}
                </p>
              </div>
            </div>
            <Button size="sm" className="shrink-0" aria-label={`${button}: ${name}`} onClick={() => onOpen(item.id, item.target)}>
              {button}
            </Button>
          </li>
        );
      })}
    </ListPanel>
  );
}

function focusBeside(button: HTMLElement) {
  const row = button.closest('li');
  const beside = row?.nextElementSibling ?? row?.previousElementSibling;
  beside?.querySelector('button')?.focus();
}

export function TaskList({
  title,
  tone,
  empty,
  groups,
  gotIt = false,
  onOpen,
}: {
  title: string;
  tone: string;
  empty: string;
  groups: readonly ManagerTasks[];
  gotIt?: boolean;
  onOpen: Open;
}) {
  const count = countOf(groups);
  return (
    <ListPanel heading={`${title} · ${String(count)}${gotIt ? ' new' : ''}`} tone={tone} empty={count === 0 ? empty : null}>
      {groups.map((group) => (
        <ManagerGroup key={group.manager.id} group={group} gotIt={gotIt} onOpen={onOpen} />
      ))}
    </ListPanel>
  );
}

function doneLine({ small, tasks }: ManagerTasks): string {
  return `${String(tasks.length)} ${small ? 'small ' : ''}${tasks.length === 1 ? 'task' : 'tasks'}`;
}

function workingLine({ tasks }: ManagerTasks): string {
  return STANDINGS.map((standing) => ({ standing, count: tasks.filter((task) => task.standing === standing).length }))
    .filter(({ count }) => count > 0)
    .map(({ standing, count }) => `${String(count)} ${standing}`)
    .join(', ');
}

function ManagerGroup({ group, gotIt, onOpen }: { group: ManagerTasks; gotIt: boolean; onOpen: Open }) {
  const { manager, tasks } = group;
  const { takeOffHome } = useHomeStore();
  const [open, setOpen] = useState(false);
  const count = gotIt ? doneLine(group) : workingLine(group);
  return (
    <li className={DIVIDED}>
      <div className={ROW}>
        <button
          type="button"
          aria-expanded={open}
          aria-label={`${manager.name}, ${count}`}
          onClick={() => setOpen(!open)}
          className={cx('touch-target flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-control text-left', focusRing)}>
          <ChevronRight size={16} aria-hidden className={cx('shrink-0 text-text-muted transition-transform', open && 'rotate-90')} />
          <span className="min-w-0 [overflow-wrap:anywhere]">
            <span className="flex items-center gap-1.5 text-style-body text-heading">
              <Portrait emoji={manager.emoji} small />
              {manager.name}
            </span>
            <span className="block text-style-caption">{count}</span>
          </span>
        </button>
        {gotIt ? (
          <Button
            size="sm"
            className="shrink-0"
            aria-label={`Got it: all of ${manager.name}`}
            onClick={(event) => {
              focusBeside(event.currentTarget);
              for (const task of tasks) takeOffHome(task.id);
            }}>
            Got it · {tasks.length}
          </Button>
        ) : null}
      </div>
      {open ? (
        <ul className="mt-2.5">
          {tasks.map((task) => (
            <li key={task.id} data-home-row={task.id} className={cx(ROW, DIVIDED, 'pl-6')}>
              <span className="flex min-w-0 flex-1 items-center gap-2">
                <StateIcon {...task.signal} />
                <button
                  type="button"
                  onClick={() => onOpen(task.id, task.target)}
                  className={cx(
                    'touch-target min-w-0 cursor-pointer text-left text-style-body text-heading [overflow-wrap:anywhere] hover:underline',
                    focusRing,
                  )}>
                  {task.title}
                </button>
              </span>
              {gotIt ? (
                <Button
                  size="sm"
                  className="shrink-0"
                  aria-label={`Got it: ${task.title}`}
                  onClick={(event) => {
                    focusBeside(event.currentTarget);
                    takeOffHome(task.id);
                  }}>
                  Got it
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}
