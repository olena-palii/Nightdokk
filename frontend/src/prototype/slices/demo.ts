import { useCallback, useMemo } from 'react';
import type { DemoControls } from '@/store/demo';
import { demoEventRun } from '@/domain/attention';
import type { ProviderLimit, Run, SoundEvent } from '@/domain/types';
import { demoReport, elapsedMinutes } from '@/prototype/runHelpers';
import type { Setter } from './setter';

interface EventTargets {
  setLimits: Setter<ProviderLimit[]>;
  setRuns: Setter<Run[]>;
  isProjectVisible: (projectId: string | null) => boolean;
  completeBlindRounds: DemoControls['completeBlindRounds'];
}

export function useMockDemo({ setLimits, setRuns, isProjectVisible, completeBlindRounds }: EventTargets) {
  const simulateEvent = useCallback(
    (event: SoundEvent) => {
      if (event === 'limit') {
        setLimits((previous) =>
          previous.map((limit) =>
            limit.provider === 'claude' && limit.windows
              ? {
                  ...limit,
                  windows: limit.windows.map((window) => (window.kind === '5h' ? { ...window, remainingPct: 9 } : window)),
                }
              : limit,
          ),
        );
        return;
      }
      setRuns((previous) => {
        const target = demoEventRun(previous, isProjectVisible);
        return previous.map((run) => {
          if (run !== target) return run;
          const atMin = elapsedMinutes(run);
          if (event === 'request') {
            const question = 'The fix needs a new dev dependency. Add it, or keep the hand-written clock?';
            return {
              ...run,
              status: { state: 'waiting_input', reason: 'question' },
              question,
              stream: [
                ...run.stream,
                { stage: run.stage, minutesAgo: 0, at: new Date().toTimeString().slice(0, 8), kind: 'ask', text: question },
              ],
              now: 'Waiting for your answer about a new dependency',
              updatedMinAgo: 0,
              events: [...run.events, { atMin, kind: 'ask', label: 'Asked about a new dependency' }],
            };
          }
          return {
            ...run,
            status: { state: 'completed' },
            stage: 'review',
            review: demoReport(run),
            now: 'Ready for your review',
            updatedMinAgo: 0,
            pr: {
              number: run.pr?.number ?? 230,
              title: run.title,
              state: 'open',
              checks: { passed: 9, failed: 0, pending: 0 },
              review: 'awaiting_you',
              conflict: false,
              unresolvedComments: 0,
              unavailableReason: null,
            },
          };
        });
      });
    },
    [isProjectVisible, setLimits, setRuns],
  );
  const store = useMemo<DemoControls>(() => ({ simulateEvent, completeBlindRounds }), [simulateEvent, completeBlindRounds]);
  return { store };
}
