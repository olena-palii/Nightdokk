import type { OpenQuestion } from '@/domain/managers';
import { TODAY } from '@/domain/today';
import { createRun } from './createRun';
import type { AcceptanceCriterion, BoardTask, ReportBlock, Run, RunReviewReport, StatusChange } from '@/domain/types';

const met = (text: string, evidence: string): AcceptanceCriterion => ({ text, met: true, evidence });
const notChecked = (body: string): ReportBlock => ({ kind: 'text', title: 'Not checked', body });
const report = (summary: string, criteria: AcceptanceCriterion[], ...blocks: ReportBlock[]): RunReviewReport => ({
  summary,
  criteria,
  blocks: [{ kind: 'criteria' }, ...blocks],
});

const HOME_REPORTS: Readonly<Record<string, RunReviewReport>> = {
  'run-062': report('The workflow file is read once and kept.', [met('A changed file is read again', 'workflow.test.ts')]),
  'run-063': report('Every dialog now closes with Escape.', [met('Unsaved text is asked about first', 'Dialog.test.tsx')]),
  'run-066': report('The card you reach with the keyboard has a ring.', [met('The ring shows in both themes', 'board.test.tsx')]),
  'run-067': report('A provider call that fails is tried again, each time later.', [met('No request is paid twice', 'provider.test.ts')]),
  'run-068': report('The log says when each container started.', [met('The time is in the log', 'container.test.ts')]),
  'run-073': report('Every run event is saved before the API answers.', [met('A crash loses no event', 'events.test.ts')]),
  'run-074': report('Worktrees of merged runs are removed every night.', [met('A worktree with changes stays', 'prune.test.ts')]),
  'run-075': report(
    'The run filters are in one menu, and Needs you stays outside.',
    [met('Every filter works as before', 'filters.test.tsx'), met('The menu opens with the keyboard', 'filters.test.tsx')],
    {
      kind: 'comparison',
      screens: [{ id: 'scr-filters', title: 'Run filters', caption: 'The filters in one menu', kind: 'table', change: 'changed' }],
    },
    notChecked('A real tablet.'),
  ),
  'run-084': report('A new page says how to add a project.', [met('Every step was tried', 'docs/projects.md')]),
  'run-080': report('A git fetch that hangs is stopped after two minutes.', [met('The run goes on after it', 'git.test.ts')]),
  'run-081': report('The run store is split into four slices.', [met('No page changed', 'npm run test')], notChecked('A run with 10,000 events.')),
  'run-083': report('A session state has the same name on the page and in the API.', [met('Old links still work', 'route.test.ts')]),
  'run-096': report('Two workers that write at once no longer fail.', [met('A busy database is waited for', 'database.test.ts')]),
};

const WAITING_RUN = 'run-075';

function waitingForYou(run: Run): Run {
  const { pr } = run;
  if (run.id !== WAITING_RUN || !pr) return run;
  return {
    ...run,
    now: `PR #${String(pr.number)} waits for your approval`,
    managerChecking: true,
    pr: { ...pr, state: 'open', review: 'awaiting_you' },
  };
}

export function withHomeRuns(runs: readonly Run[]): Run[] {
  return runs.map((run) => {
    const review = HOME_REPORTS[run.id];
    return waitingForYou(review ? { ...run, review } : run);
  });
}

const PATH = ['ready', 'doing', 'review', 'done'] as const;

export const mergedAt = (time: string): StatusChange[] =>
  PATH.map((to, index) => ({
    at: `${TODAY} ${time}`,
    from: PATH[index - 1] ?? null,
    to,
    by: 'Agent',
    reason: to === 'done' ? 'Merged' : 'Agent at work',
  }));

const finished = (key: string, title: string, runId: string, time: string): BoardTask => ({
  id: `tsk-${key.slice(3)}`,
  key,
  boardId: 'brd-1',
  parentId: null,
  title,
  priority: null,
  waitsFor: [],
  work: { kind: 'agent', runId },
  history: mergedAt(time),
});

export const FINISHED_TASKS: readonly BoardTask[] = [
  finished('ND-75', 'Move the run filters into one menu', 'run-075', '10:40'),
  finished('ND-76', 'Let every dialog close with Escape', 'run-063', '09:40'),
  finished('ND-77', 'Show focus rings on the board cards', 'run-066', '08:15'),
];

export const LEAD_QUESTIONS: Readonly<Record<string, readonly OpenQuestion[]>> = {
  'lead-nightdokk': [
    {
      question: 'May the agent push the review fix of the hover colors?',
      reason: 'The task “Unify hover colors on secondary buttons” waits for it.',
      options: ['Yes, push it', 'No, let me look first'],
      recommended: { option: 'A', reason: 'It fixes what a check found, and the checks run again after the push.' },
    },
  ],
};

const queued = (id: string, title: string, branch: string): Run =>
  createRun({
    id,
    projectId: 'nightdokk',
    title,
    model: 'claude-sonnet',
    effort: 'medium',
    status: { state: 'queued' },
    stage: 'work',
    skippedStages: [],
    now: 'Waits in the queue',
    branch,
    updatedMinAgo: 5,
    queuedMinAgo: 5,
  });

export const QUEUED_RUNS: readonly Run[] = [
  queued('run-124', 'Warn when the disk is almost full', 'feat/disk-warning'),
  queued('run-125', 'Show the version in Settings', 'feat/version-in-settings'),
];

const small = (key: string, title: string, runId: string): BoardTask => ({
  id: `tsk-${key.slice(3)}`,
  key,
  boardId: 'brd-small-nd',
  parentId: null,
  title,
  priority: null,
  waitsFor: [],
  work: { kind: 'agent', runId },
});

export const WAITING_TASKS: readonly BoardTask[] = [
  small('ND-78', 'Warn when the disk is almost full', 'run-124'),
  small('ND-79', 'Show the version in Settings', 'run-125'),
  small('ND-80', 'Remove the unused import in the worker module', 'run-093'),
];
