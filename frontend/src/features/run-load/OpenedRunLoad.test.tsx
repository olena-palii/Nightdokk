import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { RunStep } from '@/domain/runDetails';
import { provideRunResources } from '@/store/runResources';
import { OpenedRunLoad } from './OpenedRunLoad';

const step: RunStep = {
  id: 's1',
  title: 'Add the thing',
  state: 'running',
  reason: null,
  agent: 'coder',
  step_id: 'implement',
  started_at: null,
  finished_at: null,
  models: [],
  usage: { input_tokens: 0, output_tokens: 0 },
};

describe('the load of an opened run', () => {
  it('names the step and the agent of a peak, and says what was not measured', () => {
    render(
      provideRunResources({
        load: {
          ceiling: { cpu: 2, memoryGb: 4 },
          current: { stepId: 's1', cpu: null, memoryGb: 1 },
          peak: { cpu: { value: null, stepId: null }, memoryGb: { value: 3.9, stepId: 's1' } },
        },
      })(<OpenedRunLoad steps={[step]} />),
    );
    expect(screen.getAllByText('Not measured')).toHaveLength(2);
    expect(screen.getAllByText('implement · coder')).toHaveLength(2);
    expect(screen.getByRole('meter', { name: 'Memory now' })).toBeInTheDocument();
    expect(screen.queryByRole('meter', { name: 'CPU now' })).toBeNull();
    expect(screen.getByText('Near the ceiling')).toBeInTheDocument();
  });
});
