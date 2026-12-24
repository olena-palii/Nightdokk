import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { QuestionReplyBox } from './QuestionReplyBox';

afterEach(() => {
  vi.unstubAllGlobals();
});

it('adds dictated phrases to the answer, which is sent as usual', () => {
  class FakeRecognition {
    static last: FakeRecognition | null = null;
    onresult: ((event: unknown) => void) | null = null;
    start = vi.fn();
    stop = vi.fn();
    abort = vi.fn();
    constructor() {
      FakeRecognition.last = this;
    }
  }
  vi.stubGlobal('webkitSpeechRecognition', FakeRecognition);
  const onReply = vi.fn();
  render(<QuestionReplyBox targetId="run-105" question="Which rounding should the exporter use?" onReply={onReply} />);

  fireEvent.click(screen.getByRole('button', { name: 'Start dictation' }));
  act(() => {
    FakeRecognition.last?.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: 'Round each line' }], { isFinal: true })] });
  });
  expect(screen.getByRole('textbox', { name: 'Reply to run-105' })).toHaveValue('Round each line');

  fireEvent.click(screen.getByRole('button', { name: 'Send reply' }));
  expect(onReply).toHaveBeenCalledWith('run-105', 'Round each line');
});

it('lets you pick several options when the agent allows any number', () => {
  const onReply = vi.fn();
  const question = [
    'Which leftovers may cleanup delete? Choose any.',
    '[ ] A) Package caches.',
    '[ ] B) Build outputs.',
    '[ ] C) The whole worktree.',
  ].join('\n');
  render(<QuestionReplyBox targetId="run-106" question={question} onReply={onReply} />);
  expect(screen.getByRole('button', { name: 'Send reply' })).toBeDisabled();
  fireEvent.click(screen.getByRole('checkbox', { name: /Package caches/ }));
  fireEvent.click(screen.getByRole('checkbox', { name: /Build outputs/ }));
  fireEvent.click(screen.getByRole('checkbox', { name: /Package caches/ }));
  expect(screen.getByRole('checkbox', { name: /Build outputs/ })).toHaveAttribute('aria-checked', 'true');
  expect(screen.getByRole('checkbox', { name: /Package caches/ })).toHaveAttribute('aria-checked', 'false');
  fireEvent.click(screen.getByRole('checkbox', { name: /whole worktree/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Send reply' }));
  expect(onReply).toHaveBeenCalledWith('run-106', 'B) Build outputs.\nC) The whole worktree.');
});
