import { TODAY } from './today';
import type { ProviderId } from './types';

export type HistoryKind = 'merged' | 'ready' | 'started' | 'failed' | 'waiting';

export interface HistoryContribution {
  provider: ProviderId;
  agent: string;
  tokens: number;
}

export interface HistoryEntry {
  id: string;
  projectId: string;
  date: string;
  time: string;
  kind: HistoryKind;
  title: string;
  runId: string;
  profile?: string;
  contributions: readonly HistoryContribution[];
  reviewRejections?: number;
  rollbackBlocker?: RollbackBlocker;
  rollbackFailure?: string;
}

export type RollbackBlocker = { kind: 'database' } | { kind: 'later_changes'; count: number };

export interface HistoryDay {
  date: string;
  tokens: number;
  entries: readonly HistoryEntry[];
}

export interface AgentTotal {
  name: string;
  agent: string;
  tokens: number;
  sharePct: number;
}

export interface HistorySummary {
  tokens: number;
  runs: number;
  activeDays: number;
  agents: readonly AgentTotal[];
}

export function agentName({ agent, provider }: HistoryContribution): string {
  return `${agent} · ${provider}`;
}

export function entryTokens(entry: HistoryEntry): number {
  return entry.contributions.reduce((sum, { tokens }) => sum + tokens, 0);
}

const totalTokens = (entries: readonly HistoryEntry[]) => entries.reduce((sum, entry) => sum + entryTokens(entry), 0);

export function runStartDays(entries: readonly HistoryEntry[]): (runId: string) => string {
  const days = new Map<string, string>();
  for (const { runId, date } of entries) {
    const known = days.get(runId);
    if (known === undefined || date < known) days.set(runId, date);
  }
  return (runId) => days.get(runId) ?? TODAY;
}

export function groupByDay(entries: readonly HistoryEntry[]): HistoryDay[] {
  const byDate = new Map<string, HistoryEntry[]>();
  for (const entry of entries) {
    byDate.set(entry.date, [...(byDate.get(entry.date) ?? []), entry]);
  }
  return [...byDate]
    .map(([date, dayEntries]) => ({
      date,
      tokens: totalTokens(dayEntries),
      entries: dayEntries.sort((a, b) => b.time.localeCompare(a.time)),
    }))
    .sort((a, b) => b.date.localeCompare(a.date));
}

export function summarize(entries: readonly HistoryEntry[]): HistorySummary {
  const tokens = totalTokens(entries);
  const byAgent = new Map<string, { agent: string; tokens: number }>();
  for (const contribution of entries.flatMap((entry) => entry.contributions)) {
    const name = agentName(contribution);
    byAgent.set(name, { agent: contribution.agent, tokens: (byAgent.get(name)?.tokens ?? 0) + contribution.tokens });
  }
  return {
    tokens,
    runs: new Set(entries.map((entry) => entry.runId)).size,
    activeDays: new Set(entries.map((entry) => entry.date)).size,
    agents: [...byAgent]
      .map(([name, total]) => ({
        name,
        agent: total.agent,
        tokens: total.tokens,
        sharePct: tokens === 0 ? 0 : Math.round((total.tokens / tokens) * 100),
      }))
      .sort((a, b) => b.tokens - a.tokens),
  };
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function formatDay(date: string): string {
  const day = new Date(`${date}T00:00:00Z`);
  return [WEEKDAYS[day.getUTCDay()], String(day.getUTCDate()), MONTHS[day.getUTCMonth()], String(day.getUTCFullYear())].join(' ');
}
