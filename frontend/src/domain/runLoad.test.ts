import { describe, expect, it } from 'vitest';
import { formatLoad, isNearCeiling, usageTone, stepPlace, summarizeLoad, type StepLoad } from './runLoad';

const ceiling = { cpu: 2, memoryGb: 4 };
const step = (stepId: string, cpu: number, memoryGb: number, current: StepLoad['current'] = null): StepLoad => ({
  stepId,
  peak: { cpu, memoryGb },
  current,
});

describe('run load', () => {
  it('has no load when no step ran in a container', () => {
    expect(summarizeLoad(ceiling, [])).toBeNull();
  });

  it('names the step of each peak on its own', () => {
    const load = summarizeLoad(ceiling, [step('s1', 1.8, 1.2), step('s2', 0.9, 3.4)]);
    expect(load?.peak).toEqual({ cpu: { value: 1.8, stepId: 's1' }, memoryGb: { value: 3.4, stepId: 's2' } });
    expect(load?.current).toBeNull();
  });

  it('takes the current load from the step that still runs', () => {
    const load = summarizeLoad(ceiling, [step('s1', 1, 2), step('s2', 1.5, 3, { cpu: 0.5, memoryGb: 1 })]);
    expect(load?.current).toEqual({ stepId: 's2', cpu: 0.5, memoryGb: 1 });
  });

  it('warns from 90 percent of the ceiling', () => {
    expect(isNearCeiling(3.6, 4)).toBe(true);
    expect(isNearCeiling(3.5, 4)).toBe(false);
  });

  it('colors a share like the budget on the same tab', () => {
    expect([usageTone(64), usageTone(65), usageTone(85)]).toEqual(['accent', 'warn', 'danger']);
  });

  it('writes a value against its ceiling', () => {
    expect(formatLoad('memoryGb', 3.4, ceiling)).toBe('3.4 of 4 GB');
    expect(formatLoad('cpu', 1, ceiling)).toBe('1.0 of 2 CPU');
  });

  it('names the stage and the agent of a step, or its label without an agent', () => {
    expect(stepPlace({ stage: 'review', agent: 'reviewer', label: 'Security review' })).toBe('Review · reviewer');
    expect(stepPlace({ agent: null, label: 'Sweep' })).toBe('Sweep');
  });
});

describe('a load that was not measured', () => {
  it('stays out of the peak, and is not shown as zero', () => {
    const unmeasured = { cpu: null, memoryGb: null };
    const load = summarizeLoad(ceiling, [
      { stepId: 's1', peak: { cpu: null, memoryGb: 2 }, current: null },
      { stepId: 's2', peak: unmeasured, current: { cpu: null, memoryGb: 1 } },
    ]);
    expect(load?.peak).toEqual({ cpu: { value: null, stepId: null }, memoryGb: { value: 2, stepId: 's1' } });
    expect(formatLoad('cpu', null, ceiling)).toBe('Not measured');
  });
});
