import { useState, type ReactNode } from 'react';
import { designOfStory } from '@/domain/designStories';
import type { Design } from '@/domain/designs';
import { managerOfBoard } from '@/domain/managerBoards';
import { ticketProjectId } from '@/domain/tasks';
import type { BoardTask } from '@/domain/types';
import { useBoardCards } from '@/features/board-cards/useBoardCards';
import { DesignBody } from '@/features/design-page/DesignBody';
import { ManagerLink } from '@/features/design-parts/ManagerLink';
import { TypeIcon } from '@/features/task-type/TypeIcon';
import { ItemKey } from '@/features/item-keys/ItemKey';
import { ProjectLabel } from '@/features/projects/ProjectLabel';
import { TaskLabels, TaskOwner, type RunFileTarget } from '@/features/task-card/TaskCard';
import { DesignPlaces } from '@/features/task-details/DesignPlaces';
import { TaskComments } from '@/features/task-comments/TaskComments';
import type { OpenedPlace } from '@/features/design-versions/DesignVersions';
import { StoryDesign } from '@/features/story-design/StoryDesign';
import { TaskDescription } from '@/features/task-description/TaskDescription';
import { TaskFiles } from '@/features/task-files/TaskFiles';
import { PriorityPicker } from '@/features/task-priority/PriorityPicker';
import { TaskRelations } from '@/features/task-relations/TaskRelations';
import { StatusReason } from '@/features/status-reason/StatusReason';
import { StatusPicker } from '@/features/task-status/StatusPicker';
import { TaskTitle } from '@/features/task-title/TaskTitle';
import { ParentLink } from '@/features/task-type/ParentName';
import { TypePicker } from '@/features/ticket-type/TypePicker';
import { useTicketType } from '@/features/ticket-type/useTicketType';
import { TicketHistory, useHistoryCount } from '@/features/status-history/TicketHistory';
import { TicketVersions } from '@/features/ticket-versions/TicketVersions';
import { useBoardsStore } from '@/store/boards';
import { useDesignsStore } from '@/store/designs';
import { useManagersStore } from '@/store/managers';
import { BackRow, EmptyState, PageHeadTrailing, Panel, Tabs } from '@/ui';

type Cards = ReturnType<typeof useBoardCards>;
type CardProps = ReturnType<Cards['getCardProps']>;

export interface TaskPageProps {
  taskId: string;
  backLabel: string;
  onBack: () => void;
  onOpenRun: (runId: string, target?: RunFileTarget) => void;
  design?: { place?: OpenedPlace };
}

type PageTab = 'overview' | 'design' | 'history' | 'versions';

interface OpenTicketProps {
  ticket: BoardTask;
  onOpenRun: TaskPageProps['onOpenRun'];
  asked: TaskPageProps['design'];
}

function pageTabs(design: Design | null, history: number, versions: number) {
  return [
    { id: 'overview' as const, label: 'Overview' },
    ...(design ? [{ id: 'design' as const, label: 'Design' }] : []),
    { id: 'history' as const, label: 'History', count: history },
    { id: 'versions' as const, label: 'Versions', count: versions },
  ];
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-start gap-2">
      <dt className="flex min-h-8 items-center text-style-caption">{label}</dt>
      <dd className="flex min-h-8 min-w-0 flex-wrap items-center gap-2">{children}</dd>
    </div>
  );
}

function TicketSummary({ card, typeField }: { card: CardProps; typeField: ReactNode }) {
  const { tickets, boards } = useBoardsStore();
  const { managers } = useManagersStore();
  const { task: ticket } = card;
  const manager = managerOfBoard(managers, ticket.boardId);
  const parent = tickets.find(({ id }) => id === ticket.parentId);
  return (
    <>
      <Fact label="Type">{typeField}</Fact>
      <Fact label="Status">
        <StatusPicker {...card} taskTitle={ticket.title} />
        <StatusReason ticket={ticket} run={card.run} />
      </Fact>
      <Fact label={card.hasParts ? 'Progress' : 'Assignee'}>
        <TaskOwner {...card} />
      </Fact>
      <Fact label="Priority">
        <PriorityPicker priority={ticket.priority} taskTitle={ticket.title} onChange={card.onPriorityChange} />
      </Fact>
      <Fact label="Project">
        <ProjectLabel projectId={ticketProjectId(ticket, boards)} />
      </Fact>
      <Fact label="Manager">{manager ? <ManagerLink name={manager.name} /> : <span className="text-style-caption">None</span>}</Fact>
      <Fact label="Part of">{parent ? <ParentLink parent={parent} /> : <span className="text-style-caption">None</span>}</Fact>
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Panel as="section" aria-label={title} padding="md" className="space-y-3">
      <h2 className="text-style-heading">{title}</h2>
      {children}
    </Panel>
  );
}

function OpenTicketPage({ ticket, onOpenRun, asked }: OpenTicketProps) {
  const { getCardProps } = useBoardCards({ taskId: undefined, onOpenRun, onOpenDetails: () => undefined });
  const [tab, setTab] = useState<PageTab>(asked ? 'design' : 'overview');
  const design = designOfStory(ticket, useDesignsStore().designs);
  const history = useHistoryCount(ticket);
  const typing = useTicketType(ticket);
  const typeField = <TypePicker {...typing} />;
  const card = getCardProps(ticket);

  const overview = (
    <div className="@container">
      <div className="grid items-start gap-4 @min-[52rem]:grid-cols-[minmax(0,1fr)_22rem]">
        <Panel as="section" aria-label="Details" padding="md" className="@min-[52rem]:col-start-2 @min-[52rem]:row-start-1">
          <dl className="space-y-1">
            <TicketSummary card={card} typeField={typeField} />
          </dl>
        </Panel>
        <div className="min-w-0 space-y-4 @min-[52rem]:col-start-1 @min-[52rem]:row-start-1">
          <Panel padding="md" className="space-y-6">
            <TaskDescription ticket={ticket} />
            <StoryDesign ticket={ticket} />
            <DesignPlaces ticket={ticket} />
            <TaskFiles ticket={ticket} />
          </Panel>
          <Section title="Relations">
            <TaskRelations ticket={ticket} />
          </Section>
          <Section title="Comments">
            <TaskComments ticket={ticket} />
          </Section>
        </div>
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <span className="flex items-center gap-1.5">
          <TypeIcon type={typing.type} />
          <ItemKey value={ticket.key} />
        </span>
        <TaskTitle ticket={ticket} level={1} />
        <TaskLabels {...card} />
      </div>
      <Tabs label="Parts of the ticket" tabs={pageTabs(design, history, ticket.versions?.length ?? 0)} value={tab} onChange={setTab} />
      {tab === 'overview' ? overview : null}
      {tab === 'design' && design ? <DesignBody key={design.id} design={design} place={asked?.place} onStoryPage /> : null}
      {tab === 'history' ? (
        <Panel padding="md">
          <TicketHistory ticket={ticket} />
        </Panel>
      ) : null}
      {tab === 'versions' ? <TicketVersions framed ticket={ticket} /> : null}
    </div>
  );
}

export function TaskPage({ taskId, backLabel, onBack, onOpenRun, design }: TaskPageProps) {
  const { tickets } = useBoardsStore();
  const ticket = tickets.find(({ id }) => id === taskId);
  return (
    <>
      <BackRow destination={backLabel} onBack={onBack} trailing={<PageHeadTrailing />} />
      {ticket ? (
        <OpenTicketPage key={ticket.id} ticket={ticket} onOpenRun={onOpenRun} asked={design} />
      ) : (
        <EmptyState>Ticket {taskId} was not found.</EmptyState>
      )}
    </>
  );
}
