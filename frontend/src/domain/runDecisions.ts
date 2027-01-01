import type { DetailTab } from './detailTabs';
import { STAGE_LABELS } from './stages';
import { stageIds, type IssueRecord, type Run, type RunEvent, type StageId } from './types';

export type JournalRole = 'Coordinator' | 'Reproduce' | 'Implement' | 'Refactor' | 'Reviewer';
export type JournalTab = Extract<DetailTab, 'issues' | 'plan' | 'chat' | 'stream'>;

export interface JournalLink {
  tab: JournalTab;
  label: string;
}

interface EntryBase {
  id: string;
  atMin: number;
  who: JournalRole;
  what: string;
  result: string;
  link: JournalLink | null;
}

export type JournalEntry = EntryBase & ({ kind: 'decision'; why: string } | { kind: 'blocker' | 'action' });
export type JournalKind = JournalEntry['kind'];
export type JournalRun = Pick<Run, 'id' | 'skippedStages' | 'events' | 'loops' | 'elapsedSec' | 'now' | 'status' | 'archived'>;

const SKIP_REASONS: Record<StageId, string> = {
  reproduce: 'The task is not a bug, so there is nothing to reproduce.',
  implement: 'The change was already written when the run started.',
  refactor: 'The change is small and leaves nothing to tidy up.',
  verify: 'Nothing in the change can be exercised by a local check.',
  ci: 'The project has no remote checks.',
  review: 'The profile has no review steps.',
};

const CHAT: JournalLink = { tab: 'chat', label: 'Question in Chat' };
const STREAM: JournalLink = { tab: 'stream', label: 'Stream' };

const EVENT_ENTRIES: Record<RunEvent['kind'], { kind: 'blocker' | 'action'; result: string; link: JournalLink | null } | null> = {
  ask: { kind: 'blocker', result: 'Waiting for your answer.', link: CHAT },
  reply: null,
  limit: { kind: 'blocker', result: 'Paused until the limit resets.', link: null },
  pr: { kind: 'action', result: 'Handed over for your review.', link: null },
  fail: { kind: 'blocker', result: 'The run stopped.', link: STREAM },
  cancel: { kind: 'action', result: 'The run stopped.', link: null },
};

const sentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);
const label = (stage: StageId) => STAGE_LABELS[stage].label;
const COORDINATOR: JournalRole = 'Coordinator';
const minutesIn = (run: JournalRun) => Math.floor(run.elapsedSec / 60);

function routeEntry(run: JournalRun): JournalEntry[] {
  if (run.skippedStages.length === 0) return [];
  const first = stageIds.find((stage) => !run.skippedStages.includes(stage));
  return [
    {
      id: 'route',
      atMin: 0,
      who: COORDINATOR,
      kind: 'decision',
      what: `Route: skipped ${run.skippedStages.map(label).join(' and ')}`,
      why: run.skippedStages.map((stage) => SKIP_REASONS[stage]).join(' '),
      result: first ? `${label(first)} comes first.` : 'No stage is left to run.',
      link: { tab: 'plan', label: 'Plan' },
    },
  ];
}

function eventEntries(run: JournalRun): JournalEntry[] {
  return run.events.flatMap((event, index) => {
    const shape = EVENT_ENTRIES[event.kind];
    if (!shape) return [];
    const next = run.events[index + 1];
    const result = event.kind === 'ask' && next?.kind === 'reply' ? sentence(next.label) : shape.result;
    return [
      {
        id: `event-${String(index)}`,
        atMin: event.atMin,
        who: COORDINATOR,
        kind: shape.kind,
        what: event.label,
        result,
        link: shape.link,
      },
    ];
  });
}

function loopEntries(run: JournalRun): JournalEntry[] {
  return run.loops.map((loop, index) => {
    const path = `the work back from ${label(loop.from)} to ${label(loop.to)}`;
    const base = { id: `loop-${String(index)}`, atMin: loop.atMin, who: COORDINATOR, link: null };
    const result = `Round ${String(index + 2)} started.`;
    if (loop.byManager) return { ...base, kind: 'decision', what: `The manager sent ${path}`, why: sentence(loop.reason), result };
    return loop.byOwner
      ? { ...base, kind: 'action', what: `You sent ${path}`, result: sentence(loop.reason) }
      : { ...base, kind: 'decision', what: `Sent ${path}`, why: sentence(loop.reason), result };
  });
}

function waitingEntry(run: JournalRun): JournalEntry[] {
  if (run.archived || run.status.state !== 'waiting_input' || run.events.at(-1)?.kind === 'ask') return [];
  const link = run.status.reason === 'permission' ? { tab: 'chat' as const, label: 'Chat' } : null;
  return [{ id: 'waiting', atMin: minutesIn(run), who: COORDINATOR, kind: 'blocker', what: run.now, result: 'Waiting for you.', link }];
}

export function derivedJournal(run: JournalRun): JournalEntry[] {
  return [...routeEntry(run), ...eventEntries(run), ...loopEntries(run), ...waitingEntry(run)];
}

export function issueEntries(run: JournalRun, issues: readonly IssueRecord[], entries: readonly JournalEntry[]): JournalEntry[] {
  const linked = new Set(entries.map((entry) => entry.link?.label));
  return issues
    .filter((issue) => issue.runId === run.id && !linked.has(`Issue ${issue.key}`))
    .map((issue) => ({
      id: `issue-${issue.id}`,
      atMin: minutesIn(run),
      who: COORDINATOR,
      kind: 'action',
      what: issue.source === 'review' ? `Recorded your feedback as ${issue.key}` : `Filed ${issue.key}`,
      result: `${sentence(issue.title)} ${issue.state === 'resolved' ? 'Resolved' : 'Open'}.`,
      link: { tab: 'issues', label: `Issue ${issue.key}` },
    }));
}

export function runJournal(run: JournalRun, issues: readonly IssueRecord[], written: readonly JournalEntry[] | undefined): JournalEntry[] {
  const entries = written ?? derivedJournal(run);
  return [...entries, ...issueEntries(run, issues, entries)].sort((a, b) => a.atMin - b.atMin);
}

export function journalView(entries: readonly JournalEntry[], withActions: boolean): JournalEntry[] {
  return entries
    .filter((entry) => withActions || entry.kind !== 'action')
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => b.entry.atMin - a.entry.atMin || b.index - a.index)
    .map(({ entry }) => entry);
}

export function journalCounts(entries: readonly JournalEntry[]): Record<JournalKind, number> {
  const counts = { decision: 0, blocker: 0, action: 0 };
  for (const { kind } of entries) counts[kind] += 1;
  return counts;
}
