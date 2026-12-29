import { reported } from '@/domain/runReports';
import type { Run, StreamEvent } from '@/domain/types';

const SIMULATED_OUTPUT = 'Done (simulated in the prototype).';

function decided(event: StreamEvent, callId: string, approved: boolean, reason: string | undefined): StreamEvent {
  if (!('call' in event) || event.call?.id !== callId || event.call.status !== 'awaiting_approval') return event;
  return {
    ...event,
    call: {
      ...event.call,
      status: approved ? 'done' : 'denied',
      output: approved ? SIMULATED_OUTPUT : undefined,
      approval: { approved, reason },
    },
  };
}

function stillWaiting(stream: Run['stream']): boolean {
  return stream.some((event) => 'call' in event && event.call?.status === 'awaiting_approval');
}

function answerText(approved: boolean, reason: string | undefined): string {
  if (approved) return 'Thanks, I ran it.';
  return `Understood, I won’t run it${reason ? `. You said: “${reason}”` : ''}. I’ll look for another way.`;
}

function resumed(run: Run, approved: boolean): Run {
  return {
    ...reported(run, approved ? 'allowed' : 'denied'),
    status: { state: 'running' },
    steps: run.steps.map((step) => (step.state === 'waiting' ? { ...step, state: 'running' } : step)),
    now: approved ? 'Continuing after your permission' : 'Looking for another way after your denial',
  };
}

export function decideToolCall(run: Run, callId: string, approved: boolean, reason?: string): Run {
  if ((run.origin ?? 'nightdokk') !== 'nightdokk') return run;
  const stream = run.stream.map((event) => decided(event, callId, approved, reason));
  if (stream.every((event, index) => event === run.stream[index])) return run;
  const at = new Date().toTimeString().slice(0, 8);
  const next = stillWaiting(stream) ? run : resumed(run, approved);
  return {
    ...next,
    updatedMinAgo: 0,
    stream: [...stream, { stage: run.stage, minutesAgo: 0, at, kind: 'text', text: answerText(approved, reason) }],
  };
}
