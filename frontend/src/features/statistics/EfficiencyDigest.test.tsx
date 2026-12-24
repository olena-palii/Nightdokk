import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import { EfficiencyDigest } from './EfficiencyDigest';

describe('EfficiencyDigest', () => {
  it('asks about the week before it shows the profiles and their cost', () => {
    render(
      <PrototypeStoreProvider>
        <EfficiencyDigest />
      </PrototypeStoreProvider>,
    );
    const titles = screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);
    const week = titles.indexOf('Is this week better than the last?');
    const cost = titles.indexOf('Cost of one accepted change, by profile');
    expect(week).toBe(0);
    expect(cost).toBeGreaterThan(week);
  });
});
