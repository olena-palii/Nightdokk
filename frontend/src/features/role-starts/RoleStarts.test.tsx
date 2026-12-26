import { render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import type { Run } from '@/domain/types';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { PrototypeStoreProvider } from '@/prototype/store';
import { RoleStarts } from './RoleStarts';

beforeEach(() => window.localStorage.clear());

it('shows how many finished runs of its profile each agent of Work worked in, and the agent that never started', () => {
  const [seed] = INITIAL_RUNS;
  if (!seed) throw new Error('No seed run');
  const step = {
    id: 's1',
    label: 'Code',
    model: 'claude-sonnet',
    modelVersion: null,
    effort: 'medium',
    state: 'done',
    minutes: 1,
    tokens: 1,
    costUsd: null,
  } as const;
  const coder = { ...step, stage: 'implement', agent: 'coder' } as const;
  const run = (id: string, profile: string, steps: Run['steps'], state: 'completed' | 'running' = 'completed'): Run => ({
    ...seed,
    id,
    profile,
    status: { state },
    steps,
  });
  render(
    <PrototypeStoreProvider>
      <RoleStarts
        runs={[
          run('a', 'Standard', [{ ...coder, attempts: 3 }]),
          run('b', 'Standard', [{ ...coder, attempts: 2 }]),
          run('c', 'Standard', [{ ...step, stage: 'reproduce', agent: 'tester', attempts: 1 }]),
          run('d', 'Standard', [{ ...coder, attempts: 1 }], 'running'),
          run('e', 'Low cost', [{ ...coder, attempts: 1 }]),
        ]}
      />
    </PrototypeStoreProvider>,
  );
  const own = within(screen.getByRole('region', { name: 'Agents of Standard' }));
  expect(own.getByText(/3 finished runs$/)).toBeVisible();
  expect(own.getByRole('img', { name: `Coordinators: ${seed.agent}` })).toBeVisible();
  expect(own.getAllByRole('listitem').map((row) => row.textContent)).toEqual([
    'Reproduce1 of 3 runs, 1 start each',
    'Implement2 of 3 runs, 2.5 starts each',
    'Refactornever started',
  ]);
  expect(own.getByRole('meter', { name: /^Implement/ })).toHaveAttribute('aria-valuenow', '67');
});
