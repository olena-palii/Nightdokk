import { Bot } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { ticketProjectId } from '@/domain/tasks';
import { isTask } from '@/domain/tickets';
import type { BoardTask, Story } from '@/domain/types';
import { useBoardCards } from '@/features/board-cards/useBoardCards';
import { DesignOf } from '@/features/design-parts/DesignLinks';
import { TypeIcon } from '@/features/task-type/TypeIcon';
import { ItemKey } from '@/features/item-keys/ItemKey';
import { ProjectLabel } from '@/features/projects/ProjectLabel';
import { TaskAgent, TaskAssigneeField, TaskLabels, type RunFileTarget } from '@/features/task-card/TaskCard';
import { DesignPlaces } from '@/features/task-details/DesignPlaces';
import { TaskComments } from '@/features/task-comments/TaskComments';
import { TaskDescription } from '@/features/task-description/TaskDescription';
import { TaskFiles } from '@/features/task-files/TaskFiles';
import { PriorityPicker } from '@/features/task-priority/PriorityPicker';
import { TaskRelations } from '@/features/task-relations/TaskRelations';
import { StatusPicker } from '@/features/task-status/StatusPicker';
import { TaskTitle } from '@/features/task-title/TaskTitle';
import { StoryLink } from '@/features/task-type/StoryName';
import { StoryProgress } from '@/features/ticket-type/StoryProgress';
import { TypePicker } from '@/features/ticket-type/TypePicker';
import { useTicketType } from '@/features/ticket-type/useTicketType';
import { TicketVersions } from '@/features/ticket-versions/TicketVersions';
import { useBoardsStore } from '@/store/boards';
import { BackRow, EmptyState, PageHeadTrailing, Panel, Tabs } from '@/ui';

type Cards = ReturnType<typeof useBoardCards>;
type CardProps = ReturnType<Cards['getCardProps']>;

export interface TaskPageProps {
  taskId: string;
  backLabel: string;
  onBack: () => void;
  onOpenRun: (runId: string, target?: RunFileTarget) => void;
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-start gap-2">
      <dt className="flex min-h-8 items-center text-style-caption">{label}</dt>
      <dd className="flex min-h-8 min-w-0 flex-wrap items-center gap-2">{children}</dd>
    </div>
  );
}

function AgentName() {
  return (
    <span className="inline-flex items-center gap-1.5 text-style-body">
      <Bot size={14} aria-hidden />
      Agent
    </span>
  );
}

function TaskSummary({ task, card, typeField }: { task: BoardTask; card: CardProps; typeField: ReactNode }) {
  const { stories, boards } = useBoardsStore();
  const story = stories.find(({ id }) => id === task.storyId);
  return (
    <>
      <Fact label="Type">{typeField}</Fact>
      <Fact label="Status">
        <StatusPicker {...card} taskTitle={task.title} />
      </Fact>
      <Fact label="Assignee">
        <div className="space-y-1">
          <div className="flex min-h-8 items-center">{task.work.kind === 'agent' ? <AgentName /> : <TaskAssigneeField {...card} />}</div>
          <TaskAgent {...card} />
        </div>
      </Fact>
      <Fact label="Priority">
        <PriorityPicker priority={task.priority} taskTitle={task.title} onChange={card.onPriorityChange} />
      </Fact>
      <Fact label="Project">
        <ProjectLabel projectId={ticketProjectId(task, boards)} />
      </Fact>
      <Fact label="Story">{story ? <StoryLink story={story} /> : <span className="text-style-caption">None</span>}</Fact>
    </>
  );
}

function StorySummary({ story, columnOf, typeField }: { story: Story; columnOf: Cards['columnOf']; typeField: ReactNode }) {
  const { boards } = useBoardsStore();
  return (
    <>
      <Fact label="Type">{typeField}</Fact>
      <Fact label="Progress">
        <StoryProgress story={story} columnOf={columnOf} />
      </Fact>
      <Fact label="Project">
        <ProjectLabel projectId={ticketProjectId(story, boards)} />
      </Fact>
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

function OpenTicketPage({ ticket, onOpenRun }: { ticket: BoardTask | Story; onOpenRun: TaskPageProps['onOpenRun'] }) {
  const { getCardProps, columnOf } = useBoardCards({ taskId: undefined, onOpenRun, onOpenDetails: () => undefined });
  const [tab, setTab] = useState<'overview' | 'versions'>('overview');
  const typing = useTicketType(ticket);
  const typeField = <TypePicker {...typing} />;
  const card = isTask(ticket) ? getCardProps(ticket) : null;

  const overview = (
    <div className="@container">
      <div className="grid items-start gap-4 @min-[52rem]:grid-cols-[minmax(0,1fr)_22rem]">
        <Panel as="section" aria-label="Details" padding="md" className="@min-[52rem]:col-start-2 @min-[52rem]:row-start-1">
          <dl className="space-y-1">
            {card ? (
              <TaskSummary task={card.task} card={card} typeField={typeField} />
            ) : (
              <StorySummary story={ticket} columnOf={columnOf} typeField={typeField} />
            )}
          </dl>
          {card ? <DesignOf taskIds={[ticket.id]} /> : null}
        </Panel>
        <div className="min-w-0 space-y-4 @min-[52rem]:col-start-1 @min-[52rem]:row-start-1">
          <Panel padding="md" className="space-y-6">
            <TaskDescription ticket={ticket} />
            <DesignPlaces ticket={ticket.key} />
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
        {card ? <TaskLabels {...card} /> : null}
      </div>
      <Tabs
        label="Parts of the ticket"
        tabs={[
          { id: 'overview', label: 'Overview' },
          { id: 'versions', label: 'Versions', count: ticket.versions?.length ?? 0 },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === 'overview' ? overview : <TicketVersions framed ticket={ticket} />}
    </div>
  );
}

export function TaskPage({ taskId, backLabel, onBack, onOpenRun }: TaskPageProps) {
  const { tasks, stories } = useBoardsStore();
  const ticket = [...tasks, ...stories].find(({ id }) => id === taskId);
  return (
    <>
      <BackRow destination={backLabel} onBack={onBack} trailing={<PageHeadTrailing />} />
      {ticket ? (
        <OpenTicketPage key={ticket.id} ticket={ticket} onOpenRun={onOpenRun} />
      ) : (
        <EmptyState>Ticket {taskId} was not found.</EmptyState>
      )}
    </>
  );
}
