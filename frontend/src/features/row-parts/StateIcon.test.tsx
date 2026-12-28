import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { STAGE_STATES } from '@/domain/stages';
import { StateIcon } from './StateIcon';

const drawing = (status: keyof typeof STAGE_STATES) =>
  render(<StateIcon state={STAGE_STATES[status].state} />).container.innerHTML.replace(/data-phase="\w+"/, '');

describe('StateIcon', () => {
  it('shows the same pause for a run that you paused and a run that a limit paused', () => {
    expect(drawing('paused_limit')).toBe(drawing('paused_user'));
  });

  it('shows a different icon for every other state of a run', () => {
    const states = ['queued', 'running', 'waiting_input', 'paused_user', 'failed', 'cancelled'] as const;
    expect(new Set(states.map(drawing)).size).toBe(states.length);
  });
});
