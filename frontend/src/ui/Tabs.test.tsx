import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { Tabs, type TabItem } from './Tabs';

type TabId = 'one' | 'two' | 'three';

const TABS: readonly TabItem<TabId>[] = [
  { id: 'one', label: 'First' },
  { id: 'two', label: 'Second' },
  { id: 'three', label: 'Third' },
];

function TabsHarness() {
  const [value, setValue] = useState<TabId>('one');
  return <Tabs label="Example tabs" tabs={TABS} value={value} onChange={setValue} />;
}

describe('Tabs', () => {
  it('supports roving tabIndex and Arrow/Home/End keyboard navigation', () => {
    render(<TabsHarness />);
    const tablist = screen.getByRole('tablist', { name: 'Example tabs' });
    const first = screen.getByRole('tab', { name: 'First' });
    const second = screen.getByRole('tab', { name: 'Second' });
    const third = screen.getByRole('tab', { name: 'Third' });

    expect(first).toHaveAttribute('aria-selected', 'true');
    expect(first).toHaveAttribute('tabindex', '0');
    expect(second).toHaveAttribute('tabindex', '-1');

    first.focus();
    fireEvent.keyDown(tablist, { key: 'ArrowRight' });
    expect(second).toHaveAttribute('aria-selected', 'true');
    expect(second).toHaveFocus();
    expect(second).toHaveAttribute('tabindex', '0');
    expect(first).toHaveAttribute('tabindex', '-1');

    fireEvent.keyDown(tablist, { key: 'End' });
    expect(third).toHaveAttribute('aria-selected', 'true');
    expect(third).toHaveFocus();

    fireEvent.keyDown(tablist, { key: 'ArrowRight' });
    expect(first).toHaveAttribute('aria-selected', 'true');
    expect(first).toHaveFocus();

    fireEvent.keyDown(tablist, { key: 'ArrowLeft' });
    expect(third).toHaveAttribute('aria-selected', 'true');
    expect(third).toHaveFocus();

    fireEvent.keyDown(tablist, { key: 'Home' });
    expect(first).toHaveAttribute('aria-selected', 'true');
    expect(first).toHaveFocus();
  });

  it.each(['altKey', 'ctrlKey', 'metaKey'])('leaves arrow shortcuts with %s to the browser', (modifier) => {
    render(<TabsHarness />);
    const first = screen.getByRole('tab', { name: 'First' });
    first.focus();
    expect(fireEvent.keyDown(first, { key: 'ArrowRight', [modifier]: true })).toBe(true);
    expect(first).toHaveAttribute('aria-selected', 'true');
    expect(first).toHaveFocus();
  });
});
