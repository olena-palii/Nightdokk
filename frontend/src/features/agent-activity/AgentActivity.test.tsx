import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { StreamEvent } from '@/domain/types';
import { ActivityBlock } from './AgentActivity';

const base = { stage: 'verify', minutesAgo: 1, at: '09:00:00' } as const;

describe('ActivityBlock', () => {
  it('shows a failed command open, with its output', () => {
    const event: StreamEvent = {
      ...base,
      kind: 'bash',
      text: 'npm test',
      call: { id: 'c1', status: 'error', output: '1 failed', seconds: 6 },
    };
    render(<ActivityBlock event={event} />);
    const block = screen.getByRole('group', { name: 'Ran npm test' });
    expect(block).toHaveAttribute('open');
    expect(within(block).getByText('Failed')).toBeInTheDocument();
    expect(within(block).getByText('6 s')).toBeInTheDocument();
    expect(within(block).getByLabelText('Terminal output')).toHaveTextContent('$ npm test 1 failed');
  });

  it('folds a finished call and treats an event without call details as done', () => {
    const { rerender } = render(
      <ActivityBlock event={{ ...base, kind: 'read', text: 'a.ts', call: { id: 'c2', status: 'done', output: '12 lines' } }} />,
    );
    expect(screen.getByRole('group', { name: 'Read a.ts' })).not.toHaveAttribute('open');
    rerender(<ActivityBlock event={{ ...base, kind: 'edit', text: 'b.ts' }} />);
    expect(within(screen.getByRole('group', { name: 'Edited b.ts' })).getByText('Done')).toBeInTheDocument();
  });

  it('shows how long the agent thought and its task list', () => {
    const { rerender } = render(<ActivityBlock event={{ ...base, kind: 'think', seconds: 14, text: 'Rounding drops a cent.' }} />);
    expect(screen.getByText('Thought for 14 s')).toBeInTheDocument();
    rerender(
      <ActivityBlock
        event={{
          ...base,
          kind: 'todos',
          text: 'Task list',
          todos: [
            { title: 'Reproduce', status: 'done' },
            { title: 'Ask', status: 'in_progress' },
            { title: 'Fix', status: 'pending' },
          ],
        }}
      />,
    );
    const list = screen.getByRole('region', { name: 'Agent task list' });
    expect(within(list).getByText('1/3')).toBeInTheDocument();
    expect(within(list).getByLabelText('In progress')).toBeInTheDocument();
  });

  it('renders nothing for a message', () => {
    const { container } = render(<ActivityBlock event={{ ...base, kind: 'text', text: 'Hi' }} />);
    expect(container).toBeEmptyDOMElement();
  });
});
