import { useState } from 'react';
import { AgentsManagerBot } from '@/features/agents-manager/AgentsManagerBot';
import { AgentsView, type AgentsViewProps } from '@/features/agents/AgentsView';
import { RunDetailPanel } from '@/features/agents/RunDetailPanel';
import type { DetailTab } from '@/domain/detailTabs';
import { AiLimitsBar } from '@/features/ai-limits/AiLimitsBar';
import type { AgentTab, IssueDialogMode, IssueTab } from '@/domain/route';
import { InboxView } from '@/features/attention/InboxView';
import { BoardsManagerBot } from '@/features/boards-manager/BoardsManagerBot';
import { BoardsView } from '@/features/boards/BoardsView';
import { TaskCard } from '@/features/task-card/TaskCard';
import { FullPageReviewView } from '@/features/full-page-review/FullPageReviewView';
import { IssuesView } from '@/features/issues/IssuesView';
import { KnowledgeView } from '@/features/knowledge/KnowledgeView';
import { NewRunForm } from '@/features/new-run/NewRunForm';
import { ProjectFilterBar } from '@/features/project-filter/ProjectFilterBar';
import { QuickCaptureForm } from '@/features/quick-capture/QuickCaptureForm';
import { RunTimeline } from '@/features/run-timeline/RunTimeline';
import { SettingsView } from '@/features/settings/SettingsView';
import { TaskPlanPanel } from '@/features/task-planning/TaskPlanPanel';
import { INITIAL_LIMITS, INITIAL_PROJECTS } from '@/mocks/mockData';
import { runStatus } from '@/domain/format';
import { nextPlan } from '@/mocks/planner';
import { PrototypeStoreProvider } from '@/prototype/store';
import { taskColumn, taskRun } from '@/domain/tasks';
import { boardColumns, type BoardTask, type TaskPlan, type TaskWork } from '@/domain/types';
import { priorities } from '@/domain/priority';
import { Chip, Panel } from '@/ui';
import { Example, Section } from '@/gallery/chrome';
import { RUN_SCENARIOS } from '@/gallery/runScenarios';
import { useRunsStore } from '@/store/runs';

export function HeaderWidgetsPage() {
  const [selectedIds, setSelectedIds] = useState<string[]>(['nightdokk']);
  const [captured, setCaptured] = useState<string | null>(null);

  return (
    <div className="flex flex-col gap-6">
      <Section title="AI Provider Limits" className="flex-col items-stretch">
        <Example title="Online node with 5h / 7d quotas & unavailable telemetry">
          <Panel padding="sm">
            <AiLimitsBar limits={INITIAL_LIMITS} nodeOnline />
          </Panel>
        </Example>
        <Example title="Offline node">
          <Panel padding="sm">
            <AiLimitsBar limits={INITIAL_LIMITS} nodeOnline={false} />
          </Panel>
        </Example>
      </Section>

      <Section title="Project Filter" className="flex-col items-stretch">
        <Panel padding="sm">
          <ProjectFilterBar
            projects={INITIAL_PROJECTS}
            selectedIds={selectedIds}
            onSelectProject={(id) => setSelectedIds([id])}
            onSelectAll={() => setSelectedIds(INITIAL_PROJECTS.map((p) => p.id))}
          />
        </Panel>
      </Section>

      <Section title="Create new run" className="flex-col items-stretch">
        <Panel padding="md" className="max-w-2xl">
          <PrototypeStoreProvider>
            <NewRunForm onCreate={() => {}} onCancel={() => {}} />
          </PrototypeStoreProvider>
        </Panel>
      </Section>

      <Section title="Quick Capture" className="flex-col items-stretch">
        <Panel padding="sm" className="flex flex-wrap items-center gap-4">
          <QuickCaptureForm onCapture={setCaptured} />
          {captured ? <span className="text-style-caption">Last captured: {captured}</span> : null}
        </Panel>
      </Section>
    </div>
  );
}

function RunPicker({ runId, onSelect }: { runId: string; onSelect: (runId: string) => void }) {
  const { runs } = useRunsStore();
  return (
    <div role="group" aria-label="Preview run" className="flex flex-wrap gap-1.5">
      {runs.map((run) => (
        <Chip key={run.id} selected={run.id === runId} onClick={() => onSelect(run.id)}>
          {run.id} · {runStatus(run).label}
        </Chip>
      ))}
    </div>
  );
}

function TimelinePreview() {
  const { runs } = useRunsStore();
  const [runId, setRunId] = useState('run-104');
  const run = runs.find((item) => item.id === runId);
  return (
    <div className="space-y-4">
      <RunPicker runId={runId} onSelect={setRunId} />
      {run && (
        <Panel padding="md" className="max-w-2xl">
          <h2 className="mb-4 text-style-heading">{run.title}</h2>
          <RunTimeline run={run} />
        </Panel>
      )}
    </div>
  );
}

export function TimelineGalleryPage() {
  return (
    <PrototypeStoreProvider>
      <TimelinePreview />
    </PrototypeStoreProvider>
  );
}

function RunDetailPreview() {
  const { runs } = useRunsStore();
  const [runId, setRunId] = useState('run-103');
  const [detailTab, setDetailTab] = useState<DetailTab>('chat');
  const run = runs.find((item) => item.id === runId);
  return (
    <div className="space-y-4">
      <RunPicker runId={runId} onSelect={setRunId} />
      {run ? (
        <div className="max-w-2xl">
          <RunDetailPanel
            onOpenFullPage={() => {}}
            session={run.kind === 'job'}
            run={run}
            detailTab={detailTab}
            onDetailTabChange={setDetailTab}
            onClose={() => {}}
          />
        </div>
      ) : null}
    </div>
  );
}

export function RunDetailGalleryPage() {
  return (
    <PrototypeStoreProvider>
      <RunDetailPreview />
    </PrototypeStoreProvider>
  );
}

export function AttentionGalleryPage() {
  return (
    <PrototypeStoreProvider>
      <InboxView onOpenConversion={() => {}} />
    </PrototypeStoreProvider>
  );
}

function useAgentsViewProps(): AgentsViewProps {
  const [tab, setTab] = useState<AgentTab>('orchestrators');
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<DetailTab>('chat');
  return {
    tab,
    selectedRunId,
    detailTab,
    onTabChange: setTab,
    onSelectRun: (runId, tab) => {
      setSelectedRunId(runId);
      if (tab) setDetailTab(tab);
    },
    onDetailTabChange: setDetailTab,
    onOpenFullPage: () => {},
    onOpenSetup: () => {},
  };
}

export function AgentStatesGalleryPage() {
  const agents = useAgentsViewProps();
  return (
    <PrototypeStoreProvider initialRuns={RUN_SCENARIOS}>
      <AgentsView {...agents} />
    </PrototypeStoreProvider>
  );
}

export function AgentsGalleryPage() {
  const agents = useAgentsViewProps();
  return (
    <PrototypeStoreProvider>
      <div className="space-y-6">
        <AgentsView {...agents} />
        <Section title="Agents Manager Chatbot" className="flex-col items-stretch">
          <AgentsManagerBot activeRunId={agents.selectedRunId} embedded defaultOpen />
        </Section>
      </div>
    </PrototypeStoreProvider>
  );
}

const PLAN_ANSWERS = [
  { question: 'What kind of task is this?', answer: 'A) Bug: reproduce it with a failing test first' },
  { question: 'How should the result be checked before your review?', answer: 'A) Automated tests only' },
];

const PLAN_STATES: readonly { title: string; plan: TaskPlan }[] = [
  { title: "Let's start?", plan: { state: 'not_started' } },
  { title: 'Planning', plan: { state: 'thinking', answers: PLAN_ANSWERS.slice(0, 1) } },
  { title: 'Question for you', plan: nextPlan([]) },
  { title: 'Plan to approve', plan: nextPlan(PLAN_ANSWERS) },
];

const CARD_DEMOS: readonly { title: string; work: TaskWork }[] = [
  { title: 'Human task in Backlog', work: { kind: 'human', column: 'backlog' } },
  { title: 'Human task in Doing', work: { kind: 'human', column: 'doing' } },
  ...PLAN_STATES.map(({ title, plan }) => ({ title, work: { kind: 'planning' as const, plan } })),
  ...RUN_SCENARIOS.map((run) => ({
    title: run.title,
    work: { kind: 'agent' as const, runId: run.id },
  })),
];

const SCENARIOS_BY_ID = new Map(RUN_SCENARIOS.map((run) => [run.id, run]));

export function TaskCardsGalleryPage() {
  const cards = CARD_DEMOS.map(({ title, work }, index) => {
    const priority = [...priorities, null][index % (priorities.length + 1)] ?? null;
    const task: BoardTask = { id: title, key: `GC-${String(index + 12)}`, storyId: 'demo', title, work, priority, waitsFor: [] };
    return {
      task,
      column: taskColumn(task, SCENARIOS_BY_ID),
      run: taskRun(task, SCENARIOS_BY_ID),
      waitsFor: index % 3 === 0 ? ['GC-10', 'GC-11'] : [],
      fixes: index % 4 === 1 ? ['GC-9'] : [],
      blocksCount: index % 5 === 2 ? 3 : 0,
    };
  });

  return (
    <div className="flex flex-col gap-6">
      {boardColumns.map((column) => (
        <Section key={column} title={column}>
          {cards
            .filter((card) => card.column === column)
            .map((card) => (
              <div key={card.task.id} className="w-56">
                <TaskCard
                  designs={[]}
                  {...card}
                  isDragging={false}
                  onDragPress={() => {}}
                  onDelegate={() => {}}
                  onOpenPlan={() => {}}
                  onOpenRun={() => {}}
                  onOpenDetails={() => {}}
                  onPriorityChange={() => {}}
                />
              </div>
            ))}
        </Section>
      ))}
    </div>
  );
}

export function TaskPlanningGalleryPage() {
  return (
    <div className="flex flex-col gap-6">
      {PLAN_STATES.map(({ title, plan }) =>
        plan.state === 'not_started' ? null : (
          <Section key={title} title={title} className="flex-col items-stretch">
            <Panel padding="md" className="max-w-lg">
              <TaskPlanPanel taskId="task-demo" plan={plan} onAnswer={() => {}} onApprove={() => {}} onRequestChange={() => {}} />
            </Panel>
          </Section>
        ),
      )}
    </div>
  );
}

export function BoardsGalleryPage() {
  const [boardId, setBoardId] = useState<string | null>(null);
  return (
    <PrototypeStoreProvider>
      <div className="space-y-6">
        <BoardsView boardId={boardId} onSelectBoard={setBoardId} onOpenRun={() => {}} />
        <Section title="Boards Manager Chatbot" className="flex-col items-stretch">
          <BoardsManagerBot activeBoardId={boardId} embedded defaultOpen />
        </Section>
      </div>
    </PrototypeStoreProvider>
  );
}

export function KnowledgeGalleryPage() {
  const [noteId, setNoteId] = useState<string | null>(null);
  return (
    <PrototypeStoreProvider>
      <KnowledgeView noteId={noteId} onSelectNote={setNoteId} onOpenRun={() => {}} />
    </PrototypeStoreProvider>
  );
}

export function IssuesGalleryPage() {
  const [tag, setTag] = useState<string>();
  const [tab, setTab] = useState<IssueTab>('issues');
  const [dialog, setDialog] = useState<IssueDialogMode | null>(null);
  return (
    <PrototypeStoreProvider>
      <IssuesView
        dialog={dialog}
        onDialogChange={setDialog}
        tag={tag}
        onTagChange={setTag}
        tab={tab}
        onTabChange={setTab}
        onOpenRun={() => {}}
      />
    </PrototypeStoreProvider>
  );
}

function FullPageReviewPreview() {
  const [runId, setRunId] = useState('run-103');
  const [tab, setTab] = useState<DetailTab>('report');
  return (
    <div className="space-y-6">
      <RunPicker runId={runId} onSelect={setRunId} />
      <FullPageReviewView runId={runId} tab={tab} onTabChange={setTab} onBack={() => {}} />
      <Section title="Agents Manager Chatbot" className="flex-col items-stretch">
        <AgentsManagerBot activeRunId={runId} embedded defaultOpen />
      </Section>
    </div>
  );
}

export function FullPageReviewGalleryPage() {
  return (
    <PrototypeStoreProvider>
      <FullPageReviewPreview />
    </PrototypeStoreProvider>
  );
}

export function SettingsGalleryPage() {
  return (
    <PrototypeStoreProvider>
      <SettingsView />
    </PrototypeStoreProvider>
  );
}
