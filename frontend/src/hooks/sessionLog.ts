import type { SessionEvent } from '@/api/types';
import type { LogEntry } from '@/domain/sessionLog';

const TOO_LONG = 'This text is too long to show here.';

type Hosts = Extract<SessionEvent, { kind: 'network_blocked' }>['payload'];

function blockedText(payload: Hosts): string {
  if ('truncated' in payload) return 'Nightdokk blocked the network access of the agent.';
  const hosts = payload.hosts.map(({ host, count }) => (count === 1 ? host : `${host} (${String(count)} times)`));
  const more = payload.more_hosts > 0 ? ` and ${String(payload.more_hosts)} more` : '';
  return `Nightdokk blocked the network access to ${hosts.join(', ')}${more}.`;
}

function toEntry(event: SessionEvent): LogEntry | null {
  const { id, created_at: at } = event;
  switch (event.kind) {
    case 'input_requested':
      return { kind: 'question', id, at, text: 'prompt' in event.payload ? event.payload.prompt : TOO_LONG, files: [] };
    case 'user_reply':
      return 'text' in event.payload
        ? { kind: 'answer', id, at, text: event.payload.text, files: event.payload.files }
        : { kind: 'answer', id, at, text: TOO_LONG, files: [] };
    case 'tool_call':
      return { kind: 'tool', id, name: 'name' in event.payload ? event.payload.name : 'a tool', times: 1 };
    case 'network_blocked':
      return { kind: 'note', id, at, text: blockedText(event.payload) };
    case 'warning':
      return { kind: 'note', id, at, text: 'Nightdokk could not read a line that the agent wrote.' };
    case 'state_changed':
      return null;
  }
}

export function sessionLog(events: readonly SessionEvent[]): LogEntry[] {
  const log: LogEntry[] = [];
  for (const event of events) {
    const entry = toEntry(event);
    const last = log.at(-1);
    if (entry?.kind === 'tool' && last?.kind === 'tool' && last.name === entry.name)
      log[log.length - 1] = { ...last, times: last.times + 1 };
    else if (entry) log.push(entry);
  }
  return log;
}
