import type { Run } from '@/domain/types';
import { DEFAULT_PROFILE, DOUBLE_REVIEW, LOW_COST } from './profiles';

type ReportSeed = Pick<Run, 'report' | 'profile'>;

export const RUN_REPORT_SEEDS: Record<string, ReportSeed> = {
  'run-105': {  profile: DEFAULT_PROFILE,
    report: 'The two roundings disagree by one cent per row. I need your call on which one the export should keep.',
  },
  'run-106': {  profile: DOUBLE_REVIEW,
    report: 'Idle worktrees pile up after a crash. I can keep them for a day or drop them at once. Which do you want?',
  },
  'run-104': {  profile: DEFAULT_PROFILE,
    report: 'The prototype is split into modules. I need to know where the gallery should open before I wire the last route.',
  },
  'run-103': {  profile: DEFAULT_PROFILE,
    report: 'Mixed-currency rows are rejected with the row number in the message. The pull request is ready for you.',
  },
  'session-57': {  profile: DEFAULT_PROFILE,
    report: "I'm hammering the backup with concurrent writes and checking every snapshot restores to a consistent state.",
  },
  'session-41': {  profile: DEFAULT_PROFILE,
    report: "The chime clips at the attack. I paused on the Codex quota and I'll continue the moment it resets.",
  },
  'session-58': {  profile: DEFAULT_PROFILE,
    report: 'The session logs make the backup grow: they are kept uncompressed.',
  },
  'run-126': {  profile: DOUBLE_REVIEW, report: 'The filter is saved when you change it. GPT Sol went on with the step after Claude ran out.' },
  'run-127': {  profile: DEFAULT_PROFILE, report: "Half of the totals round like the bank now. I'm waiting for Claude's limit." },
  'run-128': {  profile: DOUBLE_REVIEW, report: "The preview stays for short notes. I'm waiting until one of the limits is full again." },
  'run-107': {  profile: DOUBLE_REVIEW,
    report: "The patch marks every P0 and P1 finding. I'm checking each one against the diff before I file my review.",
  },
  'run-108': {  profile: DEFAULT_PROFILE,
    report: 'The container ran out of memory while I was batching notifications. I stopped before handing over a commit.',
  },
  'run-109': {  profile: LOW_COST, report: "The plan for the volume slider is approved. I'm waiting for a free worker." },
  'run-110': {  profile: DEFAULT_PROFILE, report: 'The review fix for the hover colors is ready. I need your permission to push it.' },
  'run-111': {  profile: DEFAULT_PROFILE, report: 'Light and dark palettes share one set of tokens now. Merged.' },
  'run-112': {  profile: DEFAULT_PROFILE, report: 'The acceptance criteria render as a checklist on the report. Merged.' },
  'run-113': {  profile: DEFAULT_PROFILE, report: 'Runs that wait for an answer now have an inline reply box. Merged.' },
  'run-120': {  profile: DEFAULT_PROFILE, report: 'You stopped me while I compared the totals with the statement.' },
  'run-114': {  profile: DEFAULT_PROFILE, report: "Re-importing a statement no longer doubles rows. The main branch changed the same lines, so I'm merging it and answering two review comments." },
  'run-115': {  profile: DEFAULT_PROFILE,
    report: 'Account names show in the transfer list. The main branch changed the same lines after my checks passed, so I can fix the conflict when you say so.',
  },
  'run-116': {  profile: DEFAULT_PROFILE,
    report: 'The account list shows the last used account first. I resolved the conflict you sent me back for, and every check passed again.',
  },
  'run-117': {  profile: DOUBLE_REVIEW,
    report: "A refund split into three payments still doesn't match. Verify sent my work back, and I'm out of rounds.",
  },
  'run-118': {  profile: DEFAULT_PROFILE, report: 'The history groups by day. I stopped at the $5.00 budget while checking the grouped list.' },
  'run-119': {  profile: DEFAULT_PROFILE, report: 'The backup time shows in Settings and the pull request is open. CI cannot start until the minutes reset.' },
  'run-121': { profile: DEFAULT_PROFILE, report: "I'm reading the code before I ask you about the plan." },
  'run-122': { profile: DEFAULT_PROFILE, report: 'I need an answer from you before I can write the plan.' },
  'run-123': { profile: DEFAULT_PROFILE, report: 'The plan is ready. I start when you approve it.' },
  'run-124': { profile: DEFAULT_PROFILE, report: 'I start as soon as an agent is free.' },
  'run-125': { profile: DEFAULT_PROFILE, report: 'I start as soon as an agent is free.' },
  'desk-7f3a': {  profile: DEFAULT_PROFILE, report: "I'm waiting for a permission in Claude Desktop before I touch the release notes script." },
  'term-91c2': {  profile: DEFAULT_PROFILE, report: 'The statement parser re-reads the file once per row. I explained it in the terminal.' },
  'desk-2c18': {  profile: DEFAULT_PROFILE, report: 'The settings export command has its new name. I updated its help text in Claude Desktop.' },
  'mgr-boards': {  profile: DEFAULT_PROFILE, report: "I'm watching the boards." },
};

export const DEFAULT_REPORT: ReportSeed = {  profile: DEFAULT_PROFILE, report: "I'm getting started on this run." };

export function seedReport(id: string): ReportSeed {
  return RUN_REPORT_SEEDS[id] ?? DEFAULT_REPORT;
}

const FINISHED_REPORT: Record<string, string> = {
  completed: 'Finished and handed over. The change is in.',
  failed: 'I stopped when a check failed and could not get past it.',
  cancelled: 'You stopped me before I handed over a commit.',
};

export function fallbackReport(seed: { status: { state: string } }): ReportSeed {
  return { profile: DEFAULT_PROFILE, report: FINISHED_REPORT[seed.status.state] ?? DEFAULT_REPORT.report };
}
