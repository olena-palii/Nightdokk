import type { ReactNode } from 'react';
import type { DetailTab } from '@/domain/detailTabs';
import { branchOf, listedStatus } from '@/domain/listedRuns';
import type { OpenApproval, OpenQuestion } from '@/domain/orchestratorRuns';
import type { RunDetail, RunStep } from '@/domain/runDetails';
import { questionPlace } from '@/features/answer-chat/questionPlace';
import type { Decision } from '@/features/quick-decision/RunDecision';
import { WorkFacts } from '@/features/run-facts/WorkFacts';
import { RunPullRequestFact } from '@/features/run-pull-request/RunPullRequestFact';
import { useRequestDecision } from '@/features/run-pull-request/useRequestDecision';
import { RunPanelFrame } from '@/features/run-panel/RunPanelFrame';
import { useRefusal, type RefusalWatch } from '@/features/sending/useRefusal';
import { useSending } from '@/features/sending/useSending';
import { useOrchestratorRunsStore } from '@/store/orchestratorRuns';
import { useRunDetailsStore, type RunDetailsLoad } from '@/store/runDetails';
import { Button, EmptyState, Panel, type TabItem } from '@/ui';
import { CancelOpenedRun } from './CancelOpenedRun';
import { OpenedRunEffort } from './OpenedRunEffort';
import { OpenedRunHead } from './OpenedRunHead';
import { RunQuestion } from './RunQuestion';

type OpenedTab = Extract<DetailTab, 'chat' | 'overview' | 'effort'>;

export interface OpenedRunProps {
  runId: string;
  tab: DetailTab;
  onTabChange: (tab: DetailTab) => void;
  level: 1 | 2;
  actions: ReactNode;
}

const TABS: readonly TabItem<OpenedTab>[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'effort', label: 'Effort' },
];

function tabsOf({ question }: RunDetail, tab: DetailTab): readonly TabItem<OpenedTab>[] {
  return question ? [{ id: 'chat', label: 'Chat', count: tab === 'chat' ? undefined : 1 }, ...TABS] : TABS;
}

const bar = { pinned: true, content: null, expandLabel: null } as const;

function useApproval(run: RunDetail, approval: OpenApproval | null, { refusal, watch }: RefusalWatch): Decision | null {
  const { approve } = useRunDetailsStore();
  const { readAgain } = useOrchestratorRunsStore();
  const { sending, send } = useSending(approval?.session_id ?? '');
  if (!approval) return null;
  const { text } = listedStatus(run);
  const onApprove = async () => {
    await send(() => watch(approval.session_id, 'Approving failed', () => approve(run.id, approval.session_id)));
    readAgain();
  };
  return {
    ...bar,
    text: refusal ? `${text}. ${refusal.text}` : text,
    actionable: true,
    quick: (
      <Button size="sm" variant="success" disabled={sending} onClick={() => void onApprove()}>
        Approve
      </Button>
    ),
  };
}

function questionDecision({ question }: RunDetail, { refusal }: RefusalWatch, active: OpenedTab, onOpenChat: () => void): Decision | null {
  const outdated = refusal && refusal.about !== (question && questionPlace(question)) ? refusal.text : null;
  if (!question || active === 'chat') return outdated === null ? null : { ...bar, text: outdated, actionable: false };
  return {
    ...bar,
    text: [outdated, `The agent asks: ${question.prompt}`].filter(Boolean).join('. '),
    actionable: false,
    quick: (
      <Button size="sm" variant="primary" onClick={onOpenChat}>
        Answer in chat
      </Button>
    ),
  };
}

interface TabContentProps {
  run: RunDetail;
  steps: readonly RunStep[];
  active: OpenedTab;
  watch: RefusalWatch['watch'];
}

function TabContent({ run, steps, active, watch }: TabContentProps) {
  const { answer } = useRunDetailsStore();
  const { readAgain } = useOrchestratorRunsStore();
  const { question } = run;
  if (active === 'effort') return <OpenedRunEffort run={run} steps={steps} />;
  if (active === 'overview' || !question)
    return (
      <WorkFacts tags={run.tags} branch={branchOf(run)} sessionId={steps.at(-1)?.id ?? null}>
        {run.pull_request && <RunPullRequestFact pullRequest={run.pull_request} />}
      </WorkFacts>
    );
  const onAnswer = async ({ session_id, id }: OpenQuestion, text: string) => {
    try {
      await watch(questionPlace({ session_id, id }), 'The answer was not sent', () => answer(session_id, id, text));
    } finally {
      readAgain();
    }
  };
  return <RunQuestion title={run.title} question={question} onAnswer={onAnswer} />;
}

type Found = Extract<RunDetailsLoad, { phase: 'found' }>;

function FoundRun({ load: { run, steps }, tab, onTabChange, level, actions }: Omit<OpenedRunProps, 'runId'> & { load: Found }) {
  const tabs = tabsOf(run, tab);
  const active = tabs.find(({ id }) => id === tab)?.id ?? 'overview';
  const refusals = useRefusal(run.id);
  const approval = useApproval(run, run.approval, refusals);
  const request = useRequestDecision(run, refusals, <CancelOpenedRun key={run.id} run={run} label="Stop the run" />);
  const headActions = (
    <>
      <CancelOpenedRun key={run.id} run={run} />
      {actions}
    </>
  );
  return (
    <RunPanelFrame
      runId={run.id}
      head={<OpenedRunHead run={run} steps={steps} level={level} actions={headActions} />}
      tabs={tabs}
      active={active}
      onTabChange={onTabChange}
      fills={active === 'chat'}
      decision={approval ?? request ?? questionDecision(run, refusals, active, () => onTabChange('chat'))}>
      <TabContent run={run} steps={steps} active={active} watch={refusals.watch} />
    </RunPanelFrame>
  );
}

function emptyText(load: Exclude<RunDetailsLoad, Found>, runId: string): string {
  if (load.phase === 'loading') return 'Loading…';
  return load.phase === 'missing' ? `Run ${runId} was not found.` : `The run could not be loaded: ${load.message}`;
}

export function OpenedRun({ runId, actions, ...view }: OpenedRunProps) {
  const { load } = useRunDetailsStore();
  if (load.phase === 'found') return <FoundRun load={load} actions={actions} {...view} />;
  return (
    <Panel className="run-panel">
      {actions && <div className="flex justify-end gap-1 px-3 py-2">{actions}</div>}
      <EmptyState>{emptyText(load, runId)}</EmptyState>
    </Panel>
  );
}
