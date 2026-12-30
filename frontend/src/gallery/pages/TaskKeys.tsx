import { useState } from 'react';
import { priorities, type Priority } from '@/domain/priority';
import { ItemKey, KeyList } from '@/features/item-keys/ItemKey';
import { IssueTaskLinker } from '@/features/issue-task-link/IssueTaskLinker';
import { DependencyEditor } from '@/features/task-dependencies/DependencyEditor';
import { TaskDetails } from '@/features/task-details/TaskDetails';
import { PriorityPicker } from '@/features/task-priority/PriorityPicker';
import { PriorityBadge } from '@/features/priority-badge/PriorityBadge';
import { PrototypeStoreProvider } from '@/prototype/store';
import { useBoardsStore } from '@/store/boards';
import { Button, HumanLabel, Panel } from '@/ui';
import { Example, Section } from '@/gallery/chrome';

const PRIORITIES: readonly (Priority | null)[] = [...priorities, null];

const ROWS = [
  { id: 'a', key: 'GC-12', title: 'Parse statement header', note: 'done' },
  { id: 'b', key: 'GC-15', title: 'Reject mixed-currency CSV rows', note: 'not done' },
];

const noop = () => {};
const accept = () => true;

function PriorityDemo({ initial }: { initial: Priority | null }) {
  const [priority, setPriority] = useState(initial);
  return <PriorityPicker priority={priority} taskTitle={`Demo ${initial ?? 'none'}`} onChange={setPriority} />;
}

function OpenTaskDemo() {
  const { tasks } = useBoardsStore();
  const [taskId, setTaskId] = useState<string | null>(null);
  const task = tasks.find(({ id }) => id === taskId);
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => setTaskId('tsk-11')}>
          Task that waits for two
        </Button>
        <Button variant="secondary" onClick={() => setTaskId('tsk-22')}>
          Task waited for, fixing an issue
        </Button>
      </div>
      {task ? <TaskDetails key={task.id} task={task} facts={<HumanLabel />} onClose={() => setTaskId(null)} /> : null}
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
      <Section title="Issue severity">
        {priorities.map((priority) => (
          <Example key={priority} title={priority}>
            <PriorityBadge priority={priority} />
          </Example>
        ))}
      </Section>
      <Section title="Dependencies" className="items-stretch">
        {[
          { title: 'Waits for nothing', waitsFor: [], waitedForBy: [], refusal: null },
          { title: 'Waits for two, one done', waitsFor: ROWS, waitedForBy: [], refusal: null },
          {
            title: 'Circle refused',
            waitsFor: [],
            waitedForBy: ROWS.slice(1),
            refusal: 'GC-15 already waits for GC-18 (GC-15 → GC-18), so this would make a circle.',
          },
        ].map(({ title, ...props }) => (
          <Example key={title} title={title} className="w-full max-w-md">
            <Panel padding="md">
              <DependencyEditor
                taskKey="GC-18"
                {...props}
                waitedForByRefusal={null}
                onAdd={accept}
                onDraftChange={noop}
                onRemove={noop}
                onAddWaitedForBy={accept}
                onWaitedForByDraftChange={noop}
                onRemoveWaitedForBy={noop}
              />
            </Panel>
          </Example>
        ))}
      </Section>
      <Section title="Issue fixed by tasks" className="items-stretch">
        {[
          { title: 'Not linked', linked: [], refusal: null },
          { title: 'Linked', linked: ROWS.slice(1), refusal: null },
          { title: 'Refused', linked: ROWS.slice(1), refusal: 'ND-5 is in another project; link a task of GC.' },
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
          <OpenTaskDemo />
        </PrototypeStoreProvider>
      </Section>
    </div>
  );
}
