import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { StartRunDialog } from './StartRunDialog';

function open(onStart: (task: string, tags: readonly string[]) => Promise<void>) {
  const onClose = vi.fn();
  render(<StartRunDialog open onClose={onClose} onStart={onStart} />);
  return onClose;
}

describe('StartRunDialog', () => {
  it('starts a run with the task and its tags, then closes', async () => {
    const onStart = vi.fn(() => Promise.resolve());
    const onClose = open(onStart);
    fireEvent.change(screen.getByLabelText('Task'), { target: { value: 'Fix the bug' } });
    fireEvent.change(screen.getByLabelText('Tags'), { target: { value: 'urgent, , api' } });
    fireEvent.click(screen.getByRole('button', { name: 'Start run' }));
    await act(async () => {});
    expect(onStart).toHaveBeenCalledWith('Fix the bug', ['urgent', 'api']);
    expect(onClose).toHaveBeenCalled();
  });

  it('cannot start without a task', () => {
    open(vi.fn(() => Promise.resolve()));
    fireEvent.change(screen.getByLabelText('Task'), { target: { value: '  ' } });
    expect(screen.getByRole('button', { name: 'Start run' })).toBeDisabled();
  });

  it("shows the server's error and keeps the text", async () => {
    const onClose = open(() => Promise.reject(new Error('Nightdokk has no project to run in')));
    fireEvent.change(screen.getByLabelText('Task'), { target: { value: 'Fix the bug' } });
    fireEvent.click(screen.getByRole('button', { name: 'Start run' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Nightdokk has no project to run in');
    expect(screen.getByLabelText('Task')).toHaveValue('Fix the bug');
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('StartRunDialog while starting', () => {
  it('keeps the inputs read-only and the dialog open until the request ends', async () => {
    let finish: () => void = () => undefined;
    const onStart = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const onClose = open(onStart);
    fireEvent.change(screen.getByLabelText('Task'), { target: { value: '  Fix the bug  ' } });
    fireEvent.submit(screen.getByLabelText('Tags'));
    fireEvent.submit(screen.getByLabelText('Tags'));
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onStart).toHaveBeenCalledWith('Fix the bug', []);
    expect(screen.getByLabelText('Task')).toHaveAttribute('readonly');
    expect(screen.getByLabelText('Tags')).toHaveAttribute('readonly');
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    finish();
    await act(async () => {});
    expect(onClose).toHaveBeenCalled();
  });

  it('makes the inputs editable again after a failure, and clears the error on close', async () => {
    const onClose = open(() => Promise.reject(new Error('No')));
    fireEvent.change(screen.getByLabelText('Task'), { target: { value: 'Fix' } });
    fireEvent.click(screen.getByRole('button', { name: 'Start run' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No');
    expect(screen.getByLabelText('Task')).not.toHaveAttribute('readonly');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
