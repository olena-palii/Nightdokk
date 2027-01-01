import { HELD_UP, latestFirst, localDay, pausedStatus, rank, shownState, type ListedStatus } from './listedRuns';
import { STATE_LABEL, type ListedReason, type ListedRun, type ListedState, type OpenQuestion } from './orchestratorRuns';
import { OWNER_MOVE_LABELS } from './ownerMove';
import type { SessionTab } from './route';
import type { RunTrouble } from './runTrouble';

export interface ListedSession {
  id: string;
  title: string;
  agent: string;
  branch: string;
  state: ListedState;
  reason: ListedReason | null;
  question: OpenQuestion | null;
  tags: readonly string[];
  usage: ListedRun['usage'] | null;
  step: { runId: string; name: string } | null;
  started_at: string | null;
  finished_at: string | null;
  updated_at: string;
  archived_at: string | null;
  archiving: boolean;
}

export type ListedSessionKind = 'working' | 'orchestrator';

export const listedSessionKind = ({ step }: Pick<ListedSession, 'step'>): ListedSessionKind => (step ? 'orchestrator' : 'working');
export const listedSessionTab = ({ archived_at }: Pick<ListedSession, 'archived_at'>): SessionTab =>
  archived_at === null ? 'active' : 'archived';

export function sessionsOnTab(sessions: readonly ListedSession[], tab: SessionTab, term = ''): ListedSession[] {
  const matches = (session: ListedSession) =>
    [session.id, session.title, session.branch, session.step?.runId ?? '', STATE_LABEL[shownState(session)]].some((value) =>
      value.toLowerCase().includes(term),
    );
  const listed = sessions.filter((session) => listedSessionTab(session) === tab && matches(session));
  if (tab === 'archived') return listed.sort((a, b) => latestFirst(a.archived_at ?? '', b.archived_at ?? ''));
  return listed.sort((a, b) => rank(a) - rank(b) || latestFirst(a.updated_at, b.updated_at));
}

export const archiveDay = ({ archived_at, updated_at }: ListedSession) => localDay(new Date(archived_at ?? updated_at));

const isOpen = ({ archived_at }: ListedSession) => archived_at === null;

function heldUp({ archiving, reason }: ListedSession): string | undefined {
  if (archiving) return 'Is being archived. It takes no messages';
  return reason ? HELD_UP[reason.kind] : undefined;
}

function openStatus(session: ListedSession): ListedStatus | null {
  const text = heldUp(session);
  if (text !== undefined) return { lead: null, text };
  if (session.state === 'paused_limit') return pausedStatus(session);
  if (session.state !== 'waiting_input') return null;
  return { lead: OWNER_MOVE_LABELS.question, text: session.question?.prompt ?? 'The agent asks a question' };
}

export function sessionStatus(session: ListedSession): ListedStatus {
  const { state, reason } = session;
  const error = reason?.kind === 'session_failed' ? reason.error : null;
  return (isOpen(session) ? openStatus(session) : null) ?? { lead: null, text: error ?? STATE_LABEL[state] };
}

export const showsFailure = (session: ListedSession) => session.state === 'failed' && !(isOpen(session) && session.archiving);

export function sessionTrouble(session: ListedSession): RunTrouble | null {
  const { lead, text } = sessionStatus(session);
  if (showsFailure(session)) return { tone: 'danger', text };
  if (!isOpen(session)) return null;
  if (session.archiving || shownState(session) === 'paused_limit')
    return { tone: 'quiet', text: lead === null ? text : `${text}. ${lead}` };
  return session.state === 'waiting_input' ? { tone: 'attention', text } : null;
}
