import { render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { DocumentSheet, DocumentText } from './DocumentSheet';

it('shows a named file with its Markdown formatted and its actions', () => {
  render(
    <DocumentSheet fileName="coder.md" note="Editing v2" actions={<button type="button">Edit</button>}>
      <DocumentText>{'Read the plan.\n\n## Rules\n\n- Add a test.'}</DocumentText>
    </DocumentSheet>,
  );
  const sheet = within(screen.getByRole('article', { name: 'coder.md' }));
  expect(sheet.getByText('Editing v2')).toBeVisible();
  expect(sheet.getByRole('button', { name: 'Edit' })).toBeVisible();
  expect(sheet.getByRole('heading', { name: 'Rules' })).toBeVisible();
  expect(sheet.getByRole('listitem')).toHaveTextContent('Add a test.');
});
