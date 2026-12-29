import { expect, it } from 'vitest';
import { extensionOf, fileKind, fileSize, isPlainText } from './fileKinds';

it('tells the kind of a file by its type, then by its extension', () => {
  expect(fileKind({ name: 'shot', type: 'image/png' })).toBe('image');
  expect(fileKind({ name: 'Rows.CSV', type: '' })).toBe('table');
  expect(fileKind({ name: 'a.tar.gz', type: 'application/gzip' })).toBe('archive');
  expect(fileKind({ name: 'notes', type: 'text/plain' })).toBe('text');
  expect(fileKind({ name: 'movie.mov', type: 'video/quicktime' })).toBe('other');
  expect(extensionOf('.env')).toBe('');
});

it('shows as text only what is plain text', () => {
  expect(isPlainText({ name: 'requests.txt', type: 'text/plain' })).toBe(true);
  expect(isPlainText({ name: 'report.pdf', type: 'application/pdf' })).toBe(false);
  expect(isPlainText({ name: 'rows.xlsx', type: '' })).toBe(false);
  expect(isPlainText({ name: 'shot.png', type: 'image/png' })).toBe(false);
});

it('writes a size in the unit that reads best', () => {
  expect([0, 999, 1000, 999_499, 999_500, 2_340_000].map(fileSize)).toEqual(['0 B', '999 B', '1 KB', '999 KB', '1.0 MB', '2.3 MB']);
});
