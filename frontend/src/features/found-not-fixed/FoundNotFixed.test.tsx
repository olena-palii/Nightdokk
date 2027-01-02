import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import { FoundNotFixed } from './FoundNotFixed';

function show(runId: string) {
  return render(
    <PrototypeStoreProvider>
      <FoundNotFixed runId={runId} />
    </PrototypeStoreProvider>,
  );
}

describe('FoundNotFixed', () => {
  it('lists the issues closed without fixing, with the decision and the reason', () => {
    show('run-111');
    const section = screen.getByRole('region', { name: 'Found but not fixed' });
    const rows = within(section).getAllByRole('listitem');
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent('Badge contrast looks low in the dark theme');
    expect(rows[0]).toHaveTextContent('Not a problem');
    expect(rows[0]).toHaveTextContent('The measured contrast is 4.8 to 1, above the 4.5 minimum.');
    expect(section).toHaveTextContent('Duplicate');
    expect(section).toHaveTextContent('Later');
    expect(section).not.toHaveTextContent('Fix now');
    expect(section).not.toHaveTextContent('Old hex value left in the badge styles');
  });

  it('shows an out of plan issue as one for later', () => {
    show('run-112');
    expect(screen.getByRole('region', { name: 'Found but not fixed' })).toHaveTextContent('Later');
  });

  it('renders nothing when every issue of the run was fixed or none was found', () => {
    const { container } = show('run-104');
    expect(container).toBeEmptyDOMElement();
  });
});
