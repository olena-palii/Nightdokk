import { limitPrompt } from './limits';
import type { Run, StreamEvent } from './types';

export type TroubleTone = 'danger' | 'attention' | 'quiet';

export interface RunTrouble {
  tone: TroubleTone;
  text: string;
}

function failureText(run: Run): string {
  return run.stream.filter((event) => event.kind === 'error').at(-1)?.text ?? run.now;
}

function hasConflict({ pr }: Run): boolean {
  return pr !== null && pr.conflict && pr.state !== 'merged';
}

export function runTrouble(run: Run): RunTrouble | null {
  switch (run.status.state) {
    case 'failed':
      return { tone: 'danger', text: failureText(run) };
    case 'waiting_input':
      return { tone: 'attention', text: limitPrompt(run)?.summary ?? run.now };
    case 'paused_limit':
      return { tone: 'quiet', text: run.now };
    default:
      return hasConflict(run) ? { tone: 'danger', text: run.now } : null;
  }
}

export function eventTrouble(event: StreamEvent): TroubleTone | null {
  if (event.kind === 'error') return 'danger';
  if (event.kind === 'warn') return 'quiet';
  if (!('call' in event)) return null;
  if (event.call?.status === 'error') return 'danger';
  return event.call?.status === 'awaiting_approval' ? 'attention' : null;
}
