import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { PrototypeStoreProvider } from '@/prototype/store';
import { useIssuesStore } from '@/store/issues';
import { IssueTable } from './IssueTable';

function OneIssue({ tags, onTagChange }: { tags: string[]; onTagChange: (tag: string) => void }) {
  const [issue] = useIssuesStore().issues;
  if (!issue) return null;
  return <IssueTable issues={[{ ...issue, tags }]} searching={false} onTagChange={onTagChange} onOpenRun={vi.fn()} onEditIssue={vi.fn()} />;
}

it('shows two tags as buttons that filter, and counts the others with their names', () => {
  const onTagChange = vi.fn();
  render(
    <PrototypeStoreProvider>
      <OneIssue tags={['audio', 'contrast', 'sqlite-lock', 'ui-tokens']} onTagChange={onTagChange} />
    </PrototypeStoreProvider>,
  );

  fireEvent.click(screen.getByRole('button', { name: 'contrast' }));

  expect(onTagChange).toHaveBeenCalledWith('contrast');
  expect(screen.queryByText('sqlite-lock')).not.toBeInTheDocument();
  expect(screen.getByText('+2')).toHaveAttribute('title', 'sqlite-lock, ui-tokens');
});
