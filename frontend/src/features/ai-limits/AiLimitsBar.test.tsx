import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AiLimitsBar } from './AiLimitsBar';

describe('AiLimitsBar', () => {
  it.each([
    [0, 'Low'],
    [20, 'Low'],
    [21, 'Moderate'],
    [59, 'Moderate'],
    [60, 'Healthy'],
    [100, 'Healthy'],
  ] as const)('reports %i%% remaining as %s', (remainingPct, status) => {
    render(<AiLimitsBar limits={[{ provider: 'claude', windows: [{ kind: '5h', remainingPct, resetsIn: '1h' }] }]} />);

    expect(screen.getByRole('meter')).toHaveTextContent(`5h ${String(remainingPct)}%`);
    expect(screen.getByRole('meter')).toHaveAccessibleName(`claude 5h remaining · ${status} · Resets in 1h`);
  });

  it('shows a window that has not started without a reset, in the row and in the details', () => {
    render(<AiLimitsBar limits={[{ provider: 'claude', windows: [{ kind: '5h', remainingPct: 100 }] }]} />);

    expect(screen.getByRole('meter')).toHaveAccessibleName('claude 5h remaining · Healthy');
    fireEvent.click(screen.getByRole('button', { name: 'Show provider limits' }));
    const detail = screen.getByRole('group', { name: 'Provider limits in detail' });
    expect(detail).toHaveTextContent('100% left');
    expect(detail).not.toHaveTextContent('resets');
  });

  it('renders provider windows and unavailable telemetry honestly', () => {
    render(
      <AiLimitsBar
        limits={[
          { provider: 'claude', windows: [{ kind: '5h', remainingPct: 68, resetsIn: '1h' }] },
          { provider: 'antigravity', windows: null },
        ]}
      />,
    );

    expect(screen.getByRole('group', { name: 'claude limits' })).toHaveTextContent('5h 68%');
    expect(screen.getByRole('group', { name: 'antigravity limits' })).toHaveTextContent('unavailable');
    expect(screen.getByRole('meter', { name: /claude 5h remaining.*1h/ })).toHaveAttribute('aria-valuenow', '68');
    expect(screen.getAllByRole('meter')).toHaveLength(1);
    expect(screen.getByText('Online')).toBeVisible();
    expect(screen.getByText('node')).toBeInTheDocument();
  });

  it('opens the same detailed panel from the limits row, with each window named and no second node status', () => {
    render(
      <AiLimitsBar
        limits={[
          { provider: 'claude', windows: [{ kind: '5h', remainingPct: 14, resetsIn: '38m' }] },
          { provider: 'antigravity', windows: null },
        ]}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Show provider limits' }));
    const detail = within(screen.getByRole('group', { name: 'Provider limits in detail' }));
    expect(detail.getByRole('meter', { name: 'claude Session · 5h left · Low' })).toHaveAttribute('aria-valuenow', '14');
    expect(detail.getByText('14% left')).toBeVisible();
    expect(detail.getByText('resets in 38m')).toBeVisible();
    expect(detail.getByText('Limits unavailable')).toBeVisible();
    expect(detail.queryByText('Online')).not.toBeInTheDocument();
  });
});
