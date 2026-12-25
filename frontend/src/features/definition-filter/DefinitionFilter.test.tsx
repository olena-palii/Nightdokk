import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DefinitionFilter } from './DefinitionFilter';

function Filter() {
  const [selected, setSelected] = useState<string[]>([]);
  const [together, setTogether] = useState(false);
  return (
    <DefinitionFilter
      options={['design-review', 'test-suite', 'writer']}
      selected={selected}
      onChange={setSelected}
      together={together}
      onTogetherChange={setTogether}
    />
  );
}

describe('DefinitionFilter', () =>
  it('separates Agents and Skills, keeps selections across searches, and clears the combination filter', () => {
    render(<Filter />);
    const group = (title: string) => within(screen.getByText(title).parentElement as HTMLElement);
    expect(group('Agents').getByLabelText('writer')).toBeVisible();
    expect(group('Agents').getAllByRole('checkbox')).toHaveLength(1);
    expect(group('Skills').getByLabelText('design-review')).toBeVisible();
    expect(group('Skills').getByLabelText('test-suite')).toBeVisible();

    fireEvent.click(screen.getByLabelText('design-review'));
    fireEvent.change(screen.getByLabelText('Search definitions'), { target: { value: 'TEST' } });
    expect(screen.queryByLabelText('design-review')).toBeNull();
    fireEvent.click(screen.getByLabelText('test-suite'));
    expect(screen.getByText('2 selected')).toBeVisible();
    fireEvent.click(screen.getByLabelText('Only runs using all selected'));

    fireEvent.click(screen.getByLabelText('test-suite'));
    expect(screen.queryByLabelText('Only runs using all selected')).toBeNull();
    fireEvent.click(screen.getByLabelText('test-suite'));
    expect(screen.getByLabelText('Only runs using all selected')).not.toBeChecked();
    fireEvent.click(screen.getByLabelText('test-suite'));
    fireEvent.click(screen.getByText('Clear selection'));
    expect(screen.getByLabelText('Search definitions')).toHaveValue('');
    expect(screen.queryByText(/selected/)).toBeNull();
    expect(screen.getByLabelText('design-review')).not.toBeChecked();
    expect(screen.getByLabelText('test-suite')).not.toBeChecked();
  }));
