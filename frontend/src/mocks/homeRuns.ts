import type { OpenQuestion } from '@/domain/managers';
import { TODAY } from '@/domain/today';
import { createRun } from './createRun';
import { pictured, tested, unproven } from './donePoints';
import type { DonePoint } from '@/domain/types';
import type { BoardTask, ReportBlock, Run, RunReviewReport, StatusChange } from '@/domain/types';

const notChecked = (body: string): ReportBlock => ({ kind: 'text', title: 'Not checked', body });
const report = (summary: string, criteria: DonePoint[], ...blocks: ReportBlock[]): RunReviewReport => ({
  summary,
  criteria,
  blocks: [{ kind: 'criteria' }, ...blocks],
});

const HOME_REPORTS: Readonly<Record<string, RunReviewReport>> = {
  'run-062': report('The workflow file is read once and kept.', [tested('A changed file is read again', 'An edit of the workflow file counts at the next run.', 'a changed file is read again')]),
  'run-063': report('Every dialog now closes with Escape.', [tested('Unsaved text is asked about first', 'A dialog with typed text asks before it closes.', 'unsaved text is asked about first')]),
  'run-066': report('The card you reach with the keyboard has a ring.', [tested('The ring shows in both themes', 'The ring has enough contrast on light and dark cards.', 'the ring shows in both themes')]),
  'run-067': report('A provider call that fails is tried again, each time later.', [tested('No request is paid twice', 'A call that already answered is never sent again.', 'no request is paid twice')]),
  'run-068': report('The log says when each container started.', [tested('The time is in the log', 'Each start line begins with its time.', 'the time is in the log')]),
  'run-073': report('Every run event is saved before the API answers.', [tested('A crash loses no event', 'An event is on disk before its answer leaves.', 'a crash loses no event')]),
  'run-074': report('Worktrees of merged runs are removed every night.', [tested('A worktree with changes stays', 'Only clean worktrees are removed.', 'a worktree with changes stays')]),
  'run-075': report(
    'The run filters are in one menu, and Needs you stays outside.',
    [
      pictured('The filters are in one menu', 'One button opens every filter.', 'table'),
      tested('Every filter works as before', 'Each filter keeps the same runs.', 'keeps the same runs for every filter'),
      tested('The menu opens with the keyboard', 'Enter opens it and Escape closes it.', 'opens and closes the filter menu with the keyboard'),
      unproven('The menu is easy to find', 'No test can check this. Open the run list and look for the filter button.'),
    ],
    notChecked('A real tablet.'),
  ),
  'run-084': report('A new page says how to add a project.', [tested('Every step was tried', 'The steps of the page added a test project.', 'every step was tried')]),
  'run-080': report('A git fetch that hangs is stopped after two minutes.', [tested('The run goes on after it', 'A stopped fetch does not fail the run.', 'the run goes on after it')]),
  'run-081': report('The run store is split into four slices.', [tested('No page changed', 'Every page test passes as before.', 'no page changed')], notChecked('A run with 10,000 events.')),
  'run-083': report('A session state has the same name on the page and in the API.', [tested('Old links still work', 'A link with the old name opens the same page.', 'old links still work')]),
  'run-096': report('Two workers that write at once no longer fail.', [tested('No link in the docs is broken', 'All 412 links in the docs of three projects open.', 'opens every link in the docs'), tested('A busy database is waited for', 'A second writer waits instead of failing.', 'a busy database is waited for')]),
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
