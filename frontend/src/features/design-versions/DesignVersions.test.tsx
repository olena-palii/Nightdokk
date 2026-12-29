import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { MULTI_CURRENCY } from '@/mocks/largeDesign';
import { PrototypeStoreProvider } from '@/prototype/store';
import { DesignVersions } from './DesignVersions';

it('compares the version that changed the text with the one right before it, also when it is the current version', () => {
  const design = { ...MULTI_CURRENCY, versions: MULTI_CURRENCY.versions.slice(0, 7) };
  render(
    <PrototypeStoreProvider>
      <DesignVersions design={design} place={{ version: 1, lines: [44] }} />
    </PrototypeStoreProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Show the change' }));
  expect(screen.getByRole('region', { name: 'Version' })).toHaveTextContent('v6 to v7');
  fireEvent.click(screen.getByRole('button', { name: /version 5/i }));
  fireEvent.click(screen.getByRole('button', { name: /version 7/i }));
  expect(screen.getByRole('region', { name: 'Version' })).toHaveTextContent('v2 to v7');
});
