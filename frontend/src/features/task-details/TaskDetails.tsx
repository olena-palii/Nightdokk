import { useState, type ReactNode } from 'react';
import { designOfStory } from '@/domain/designStories';
import { formatRoute } from '@/domain/route';
import { ticketProjectId } from '@/domain/tasks';
import { TypePicker } from '@/features/ticket-type/TypePicker';
import { useTicketType } from '@/features/ticket-type/useTicketType';
import type { BoardTask } from '@/domain/types';
import { DesignBody } from '@/features/design-page/DesignBody';
import { ItemKey } from '@/features/item-keys/ItemKey';
import { ProjectLabel } from '@/features/projects/ProjectLabel';
import { TaskComments } from '@/features/task-comments/TaskComments';
import { StoryDesign } from '@/features/story-design/StoryDesign';
import { TaskDescription } from '@/features/task-description/TaskDescription';
import { TaskFiles } from '@/features/task-files/TaskFiles';
import { TaskRelations } from '@/features/task-relations/TaskRelations';
import { useRelations } from '@/features/task-relations/useRelations';
import { TaskTitle } from '@/features/task-title/TaskTitle';
import { TicketHistory, useHistoryCount } from '@/features/status-history/TicketHistory';
import { TicketVersions } from '@/features/ticket-versions/TicketVersions';
import { useBoardsStore } from '@/store/boards';
import { useDesignsStore } from '@/store/designs';
import { DesignPlaces } from './DesignPlaces';
import { Button, Panel, Tabs } from '@/ui';

export interface TaskDetailsProps {
  ticket: BoardTask;
  facts: ReactNode;
  onOpenTicket: (id: string) => void;
  onClose: () => void;
}

type DetailsTab = 'overview' | 'design' | 'relations' | 'comments' | 'history' | 'versions';

const TAB_LABELS: Record<DetailsTab, string> = {
  overview: 'Overview',
  design: 'Design',
  relations: 'Relations',
  comments: 'Comments',
  history: 'History',
  versions: 'Versions',
};

export function TaskDetails({ ticket, facts, onOpenTicket, onClose }: TaskDetailsProps) {
  const { boards } = useBoardsStore();
  const [tab, setTab] = useState<DetailsTab>('overview');
  const typing = useTicketType(ticket);
  const design = designOfStory(ticket, useDesignsStore().designs);
  const history = useHistoryCount(ticket);
  const openFullView = () => {
    window.location.hash = formatRoute({ page: 'task', taskId: ticket.id });
  };
  const relationCount = useRelations(ticket, onOpenTicket).reduce((sum, { rows }) => sum + rows.length, 0);

  const sections: Record<DetailsTab, () => ReactNode> = {
    overview: () => (
      <>
        <TaskDescription ticket={ticket} />
        <StoryDesign ticket={ticket} />
        <DesignPlaces ticket={ticket} />
        <TaskFiles ticket={ticket} />
      </>
    ),
    design: () => (design ? <DesignBody key={design.id} design={design} talk="over" onStoryPage /> : null),
    relations: () => <TaskRelations ticket={ticket} onOpenTicket={onOpenTicket} />,
    comments: () => <TaskComments ticket={ticket} />,
    history: () => <TicketHistory ticket={ticket} />,
    versions: () => <TicketVersions ticket={ticket} />,
  };

  return (
    <Panel
      as="section"
      aria-label={`Details of ${ticket.title}`}
      className="@container flex min-h-0 flex-1 flex-col overflow-hidden in-data-short:overflow-y-auto">
      <div className="shrink-0 space-y-2 border-b border-divider px-4 py-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
            <span className="flex items-center gap-1.5">
              <TypePicker iconOnly {...typing} />
              <ItemKey value={ticket.key} />
            </span>
            <ProjectLabel projectId={ticketProjectId(ticket, boards)} />
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Button variant="secondary" size="sm" onClick={openFullView}>
              Full view
            </Button>
            <Button variant="ghost" size="sm" aria-label="Close task details" onClick={onClose}>
              Close
            </Button>
          </div>
        </div>
        <TaskTitle ticket={ticket} level={2} />
        <div className="flex flex-wrap items-center gap-3">{facts}</div>
      </div>
      <Tabs
        label="Task details sections"
        tabs={[
          { id: 'overview', label: TAB_LABELS.overview },
          ...(design ? [{ id: 'design' as const, label: TAB_LABELS.design }] : []),
          { id: 'relations', label: TAB_LABELS.relations, count: relationCount },
          { id: 'comments', label: TAB_LABELS.comments, count: ticket.comments?.length ?? 0 },
          { id: 'history', label: TAB_LABELS.history, count: history },
          { id: 'versions', label: TAB_LABELS.versions, count: ticket.versions?.length ?? 0 },
        ]}
        value={tab}
        onChange={setTab}
        className="shrink-0 px-4 pt-1"
      />
      <div
        role="tabpanel"
        aria-label={TAB_LABELS[tab]}
        className="scroll-surface min-h-0 flex-1 space-y-5 overflow-y-auto p-4 in-data-short:flex-none in-data-short:overflow-visible">
        {sections[tab]()}
      </div>
    </Panel>
  );
}
