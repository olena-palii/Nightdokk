import { useId, useState } from 'react';
import { demoEventRun } from '@/domain/attention';
import { useDemoControls } from '@/store/demo';
import { useLimitsStore, type LimitsStore } from '@/store/limits';
import { useProjectsStore } from '@/store/projects';
import { useRunsStore } from '@/store/runs';
import type { SoundEvent } from '@/domain/types';
import { Badge, Button, Panel } from '@/ui';

interface DemoEvent {
  event: SoundEvent;
  label: string;
  hint: string;
  result: string;
  available: boolean;
}

const NO_AGENT_HINT = 'No agent is running. Reply to a request to continue one, or reload the page.';

type DemoRun = ReturnType<typeof demoEventRun>;

function runEvents(run: DemoRun, filterNote: string): DemoEvent[] {
  return [
    {
      event: 'request',
      label: 'Agent asks a question',
      hint: run ? `${run.id} stops and waits for your answer.` : NO_AGENT_HINT,
      result: run ? `${run.id} asked a question. Find it in Requests.${filterNote}` : '',
      available: run !== undefined,
    },
    {
      event: 'ready',
      label: 'Run becomes ready',
      hint: run ? `${run.id} finishes and waits for your review.` : NO_AGENT_HINT,
      result: run ? `${run.id} is ready for review. Find it in Ready.${filterNote}` : '',
      available: run !== undefined,
    },
  ];
}

function limitEvent(limits: LimitsStore['limits']): DemoEvent {
  const claudeWindow = limits.find((limit) => limit.provider === 'claude')?.windows?.find((window) => window.kind === '5h');
  const canDropLimit = claudeWindow !== undefined && claudeWindow.remainingPct >= 20;
  return {
    event: 'limit',
    label: 'Limit drops below 20%',
    hint: canDropLimit
      ? `The Claude 5h limit drops from ${String(claudeWindow.remainingPct)}% to 9%.`
      : 'The Claude 5h limit is already below 20%. Reload the page to reset it.',
    result: 'The Claude 5h limit dropped to 9%.',
    available: canDropLimit,
  };
}

export function DemoEventsPanel() {
  const { runs } = useRunsStore();
  const { limits } = useLimitsStore();
  const { isProjectVisible } = useProjectsStore();
  const demo = useDemoControls();
  const [result, setResult] = useState<string | null>(null);
  const id = useId();
  const headingId = `${id}-heading`;

  const run = demoEventRun(runs, isProjectVisible);
  const filterNote = run && !isProjectVisible(run.projectId) ? ' The project filter hides it now.' : '';
  const events: readonly DemoEvent[] = [...runEvents(run, filterNote), limitEvent(limits)];
  if (!demo) return null;

  return (
    <section aria-labelledby={headingId}>
      <Panel>
        <div className="border-b border-divider px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id={headingId} className="text-style-heading">
              Demo events
            </h2>
            <Badge>Prototype only</Badge>
          </div>
          <p className="text-style-caption mt-0.5">Trigger what a real agent or provider would cause. Only mock data changes.</p>
        </div>

        <ul aria-label="Demo events" className="divide-y divide-divider">
          {events.map(({ event, label, hint, result: nextResult, available }) => (
            <li key={event} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
              <p id={`${id}-${event}`} className="text-style-caption min-w-48 flex-1">
                {hint}
              </p>
              <Button
                size="sm"
                disabled={!available}
                aria-describedby={`${id}-${event}`}
                onClick={() => {
                  demo.simulateEvent(event);
                  setResult(nextResult);
                }}>
                {label}
              </Button>
            </li>
          ))}
        </ul>

        <p role="status" className="border-t border-divider px-4 py-3 text-style-body">
          {result ?? 'Nothing triggered yet.'}
        </p>
      </Panel>
    </section>
  );
}
