import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ApprovalPrompt } from './ApprovalPrompt';

describe('ApprovalPrompt', () => {
  it('allows a call by its id, or denies it with a reason for the agent', () => {
    const onDecide = vi.fn();
    render(<ApprovalPrompt call={{ id: 'c1', status: 'awaiting_approval' }} command="git push" onDecide={onDecide} />);
    expect(screen.getByRole('group', { name: 'Permission request' })).toHaveTextContent('The agent asks to run git push');
    fireEvent.click(screen.getByRole('button', { name: 'Allow' }));
    expect(onDecide).toHaveBeenLastCalledWith('c1', true);
    fireEvent.change(screen.getByRole('textbox', { name: 'Reason for denying' }), { target: { value: 'Push after review' } });
    fireEvent.click(screen.getByRole('button', { name: 'Deny' }));
    expect(onDecide).toHaveBeenLastCalledWith('c1', false, 'Push after review');
  });

  it('sends a session started elsewhere back to where it runs', () => {
    render(
      <ApprovalPrompt call={{ id: 'c2', status: 'awaiting_approval' }} command="rm -rf tmp" origin="claude-desktop" onDecide={vi.fn()} />,
    );
    expect(screen.queryByRole('button', { name: 'Allow' })).toBeNull();
    expect(screen.getByText(/Answer it in Claude Desktop/)).toBeInTheDocument();
  });

  it('shows what you decided', () => {
    const { rerender } = render(<ApprovalPrompt call={{ id: 'c3', status: 'done', approval: { approved: true } }} command="git push" />);
    expect(screen.getByText('You allowed this.')).toBeInTheDocument();
    rerender(<ApprovalPrompt call={{ id: 'c3', status: 'denied', approval: { approved: false, reason: 'Not yet' } }} command="git push" />);
    expect(screen.getByText('You denied this: Not yet')).toBeInTheDocument();
  });
});
