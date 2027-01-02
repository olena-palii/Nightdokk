import { act, renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import { agentSessionRuns } from '@/domain/agentSessions';
import { lastSessionNumber } from '@/domain/sessionIds';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { useBlindTestsStore } from '@/store/blindTests';
import { useRunsStore } from '@/store/runs';
import { PrototypeStoreProvider } from './store';

it('gives the sessions of a new blind test and a new agent numbers that no session had', () => {
  const { result } = renderHook(() => ({ runs: useRunsStore(), tests: useBlindTestsStore() }), { wrapper: PrototypeStoreProvider });
  const before = [...result.current.runs.runs, ...agentSessionRuns(INITIAL_RUNS)].map(({ id }) => id);
  const variant = {
    kind: 'job' as const,
    label: 'V',
    model: 'claude-sonnet' as const,
    effort: 'medium' as const,
    agent: 'coder',
    skills: [],
  };
  let testId = '';
  act(() => {
    testId = result.current.tests.createBlindTest({
      title: 'Compare',
      task: { kind: 'shared', prompt: 'Do it' },
      projectId: 'nightdokk',
      totalRounds: 1,
      variants: [
        { ...variant, id: 'v1' },
        { ...variant, id: 'v2' },
      ],
    });
  });
  const options = result.current.tests.blindTests.find(({ id }) => id === testId)?.rounds[0]?.options ?? [];
  const made = options.map(({ runId }) => runId);
  let started = '';
  act(() => {
    started = result.current.runs.startRun({
      kind: 'job',
      prompt: 'Check the backup',
      files: [],
      projectId: 'nightdokk',
      base: 'main',
      model: 'claude-sonnet',
      effort: 'medium',
      profile: { name: 'Standard' } as never,
      limits: { maxRounds: 7, maxBudgetUsd: 5, maxTokens: 100_000, fallbackWaitMin: 30 },
    });
  });
  const all = [...made, started];
  expect(all).toHaveLength(3);
  for (const id of all) {
    expect(id).toMatch(/^session-\d+$/);
    expect(lastSessionNumber([id])).toBeGreaterThan(lastSessionNumber(before));
  }
  expect(new Set(all).size).toBe(3);
});
