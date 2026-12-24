import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { Run } from '@/domain/types';
import type { RunLoad as Load } from '@/domain/runLoad';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { provideRunLoad } from '@/store/runLoad';
import { RunLoad } from './RunLoad';

afterEach(cleanup);

const run = INITIAL_RUNS.find((item) => item.id === 'run-105') as Run;
const stepId = 's1';
const load: Load = {
  ceiling: { cpu: 2, memoryGb: 4 },
  current: null,
  peak: { cpu: { value: 1.2, stepId }, memoryGb: { value: 3.7, stepId } },
};

const show = (value: Load | null) => render(provideRunLoad({ loadOf: () => value })(<RunLoad run={run} />));

describe('container load block', () => {
  it('shows each peak with its stage and agent, and warns near the ceiling', () => {
    show(load);
    const block = within(screen.getByRole('region', { name: 'Container load' }));
    expect(block.getByText('1.2 of 2 CPU')).toBeTruthy();
    expect(block.getByText('3.7 of 4 GB')).toBeTruthy();
    expect(block.getAllByText('Reproduce · tester')).toHaveLength(2);
    expect(block.getAllByText('Near the ceiling')).toHaveLength(1);
    expect(block.queryByRole('meter')).toBeNull();
  });

  it('shows two meters while the run works', () => {
    show({ ...load, current: { stepId, cpu: 1, memoryGb: 3 } });
    expect(screen.getByRole('meter', { name: 'CPU now' }).getAttribute('aria-valuenow')).toBe('50');
    expect(screen.getByRole('meter', { name: 'Memory now' }).getAttribute('aria-valuenow')).toBe('75');
  });

  it('shows nothing for a run that had no container', () => {
    show(null);
    expect(screen.queryByRole('region')).toBeNull();
  });
});
