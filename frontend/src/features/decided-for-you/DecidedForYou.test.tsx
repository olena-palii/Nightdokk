import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import { DecidedForYou } from './DecidedForYou';

function show(runId: string) {
  return render(
    <PrototypeStoreProvider>
      <DecidedForYou runId={runId} />
    </PrototypeStoreProvider>,
  );
}

describe('DecidedForYou', () => {
  it('lists the issues closed without fixing, with who found each, the decision and the reason', () => {
    show('run-111');
    const section = screen.getByRole('region', { name: 'Decided for you' });
    const rows = within(section).getAllByRole('listitem');
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent('Badge contrast looks low in the dark theme');
    expect(rows[0]).toHaveTextContent('Found by a reviewer · Not a problem');
    expect(rows[0]).toHaveTextContent('The measured contrast is 4.8 to 1, above the 4.5 minimum.');
    expect(section).toHaveTextContent('Duplicate');
    expect(section).toHaveTextContent('Deferred');
    expect(section).not.toHaveTextContent('Fix now');
    expect(section).not.toHaveTextContent('Old hex value left in the badge styles');
  });

  it('shows an out of plan decision in the second completed run', () => {
    show('run-112');
    expect(screen.getByRole('region', { name: 'Decided for you' })).toHaveTextContent('Out of plan');
  });

  it('renders nothing when nothing was decided for the run', () => {
    const { container } = show('run-104');
    expect(container).toBeEmptyDOMElement();
  });
});
