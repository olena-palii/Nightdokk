import { useState } from 'react';
import { priorities, type Priority } from '@/domain/priority';
import { boardColumns, taskTypes, type TicketType } from '@/domain/types';
import { StatusLabel } from '@/features/task-status/StatusLabel';
import { StatusPicker } from '@/features/task-status/StatusPicker';
import { TypePicker } from '@/features/ticket-type/TypePicker';
import { ItemKey, KeyList } from '@/features/item-keys/ItemKey';
import { IssueTaskLinker } from '@/features/issue-task-link/IssueTaskLinker';
import { TaskDetails } from '@/features/task-details/TaskDetails';
import { PriorityPicker } from '@/features/task-priority/PriorityPicker';
import { PriorityBadge } from '@/features/priority-badge/PriorityBadge';
import { PrototypeStoreProvider } from '@/prototype/store';
import { useBoardsStore } from '@/store/boards';
import { Button, HumanLabel, Panel } from '@/ui';
import { Example, Section } from '@/gallery/chrome';

const PRIORITIES: readonly (Priority | null)[] = [...priorities, null];

const LINKED = [{ id: 'b', key: 'GC-15', title: 'Reject mixed-currency CSV rows' }];

const noop = () => {};
const accept = () => true;

function PriorityDemo({ initial }: { initial: Priority | null }) {
  const [priority, setPriority] = useState(initial);
  return <PriorityPicker priority={priority} taskTitle={`Demo ${initial ?? 'none'}`} onChange={setPriority} />;
}

function TypeDemo({ initial, iconOnly = false }: { initial: TicketType; iconOnly?: boolean }) {
  const [type, setType] = useState(initial);
  return (
    <TypePicker
      iconOnly={iconOnly}
      type={type}
      types={['task', 'bug', 'story']}
      fixedBecause={null}
      title={`Demo ${initial}`}
      onChange={setType}
    />
  );
}

function OpenTicketDemo() {
  const { tasks, stories } = useBoardsStore();
  const [taskId, setTaskId] = useState<string | null>(null);
  const ticket = [...tasks, ...stories].find(({ id }) => id === taskId);
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => setTaskId('tsk-11')}>
          Task that waits for two
        </Button>
        <Button variant="secondary" onClick={() => setTaskId('tsk-22')}>
          Task waited for, fixing an issue
        </Button>
        <Button variant="secondary" onClick={() => setTaskId('st-1')}>
          Story
        </Button>
      </div>
      {ticket ? (
        <TaskDetails key={ticket.id} ticket={ticket} facts={<HumanLabel />} onOpenTicket={setTaskId} onClose={() => setTaskId(null)} />
      ) : null}
    </>
  );
}

export function TaskKeysGalleryPage() {
  return (
    <div className="flex flex-col gap-6">
      <Section title="Keys">
        <Example title="Key">
          <ItemKey value="GC-123" />
        </Example>
        <Example title="Waits for">
          <KeyList label="waits for" keys={['GC-12', 'GC-15']} />
        </Example>
        <Example title="Fixes">
          <KeyList label="fixes" keys={['ND-35']} />
        </Example>
      </Section>
      <Section title="Priority">
        {PRIORITIES.map((priority) => (
          <Example key={priority ?? 'none'} title={priority ?? 'none'}>
            <PriorityDemo initial={priority} />
          </Example>
        ))}
      </Section>
      <Section title="Type">
        {([...taskTypes, 'story'] as const).map((type) => (
          <Example key={type} title={type}>
            <TypeDemo initial={type} />
          </Example>
        ))}
        <Example title="icon only">
          <TypeDemo iconOnly initial="bug" />
        </Example>
      </Section>
      <Section title="Status">
        <Example title="Can move">
          <StatusPicker column="doing" moveTargets={['ready', 'review', 'done']} taskTitle="Demo" onMove={noop} />
        </Example>
        <Example title="In a list of relations">
          <div className="flex flex-col gap-1.5">
            {([...boardColumns, 'open', 'resolved'] as const).map((status) => (
              <StatusLabel key={status} status={status} />
            ))}
          </div>
        </Example>
        <Example title="Follows its agent">
          <StatusPicker column="review" moveTargets={[]} taskTitle="Demo" onMove={noop} />
        </Example>
      </Section>
      <Section title="Issue severity">
        {priorities.map((priority) => (
          <Example key={priority} title={priority}>
            <PriorityBadge priority={priority} />
          </Example>
        ))}
      </Section>
      <Section title="Issue fixed by tasks" className="items-stretch">
        {[
          { title: 'Not linked', linked: [], refusal: null },
          { title: 'Linked', linked: LINKED, refusal: null },
          { title: 'Refused', linked: LINKED, refusal: 'ND-5 is in another project; link a task of GC.' },
        ].map(({ title, ...props }) => (
          <Example key={title} title={title} className="w-full max-w-md">
            <Panel padding="md">
              <IssueTaskLinker issueKey="GC-9" {...props} onLink={accept} onDraftChange={noop} onUnlink={noop} />
            </Panel>
          </Example>
        ))}
      </Section>
      <Section title="Task details">
        <PrototypeStoreProvider>
          <OpenTicketDemo />
        </PrototypeStoreProvider>
      </Section>
    </div>
  );
}
