import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { expect, it } from 'vitest';
import { QuestionPrompt } from './QuestionPrompt';

function Asked({ question }: { question: string }) {
  const [draft, setDraft] = useState('');
  return (
    <>
      <QuestionPrompt targetId="run-106" promptId="prompt" question={question} draft={draft} onSelect={setDraft} />
      <output>{draft}</output>
    </>
  );
}

it('lets you pick several options when the agent allows any number', () => {
  const question = [
    'Which leftovers may cleanup delete? Choose any.',
    '[ ] A) Package caches.',
    '[ ] B) Build outputs.',
    '[ ] C) The whole worktree.',
  ].join('\n');
  render(<Asked question={question} />);
  fireEvent.click(screen.getByRole('checkbox', { name: /Package caches/ }));
  fireEvent.click(screen.getByRole('checkbox', { name: /Build outputs/ }));
  fireEvent.click(screen.getByRole('checkbox', { name: /Package caches/ }));
  expect(screen.getByRole('checkbox', { name: /Build outputs/ })).toHaveAttribute('aria-checked', 'true');
  expect(screen.getByRole('checkbox', { name: /Package caches/ })).toHaveAttribute('aria-checked', 'false');
  fireEvent.click(screen.getByRole('checkbox', { name: /whole worktree/ }));
  expect(screen.getByRole('status').textContent).toBe('B) Build outputs.\nC) The whole worktree.');
});
