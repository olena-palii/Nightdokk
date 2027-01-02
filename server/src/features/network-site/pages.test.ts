import path from 'node:path';
import { expect, it } from 'vitest';
import { linkPage, writePages } from '../../test/remoteAccess.ts';
import { temporaryFolder } from '../../test/storedSession.ts';
import { pagesIn } from './pages.ts';

function somePages() {
  const folder = temporaryFolder();
  const own = writePages(path.join(folder, 'own'), { 'index.html': 'own page', 'app.js': 'own code', 'a name.txt': 'text', data: '01' });
  writePages(path.join(own, 'folder'), { 'index.html': 'page of the folder' });
  const newer = writePages(path.join(folder, 'newer'), { 'index.html': 'newer page' });
  writePages(folder, { 'private.txt': 'private', 'own-outside': 'private' });
  const folders = [own];
  const pages = pagesIn(() => folders);
  const ask = (where: string, init: RequestInit = {}) => pages(new Request(`http://127.0.0.1:1${where}`, init));
  return { folder, own, newer, folders, ask };
}

it.each([
  ['/', 'own page', 'text/html; charset=utf-8'],
  ['/index.html', 'own page', 'text/html; charset=utf-8'],
  ['/app.js?v=1', 'own code', 'text/javascript; charset=utf-8'],
  ['/a%20name.txt', 'text', 'text/plain; charset=utf-8'],
  ['/folder/', 'page of the folder', 'text/html; charset=utf-8'],
  ['/data', '01', 'application/octet-stream'],
])('a page is sent with its kind: %s', async (where, text, type) => {
  const answer = await somePages().ask(where);

  expect([answer.status, await answer.text(), answer.headers.get('content-type')]).toEqual([200, text, type]);
});

it.each([
  '/..%2fprivate.txt',
  '/..%2fown-outside',
  '/%2e%2e%2fprivate.txt',
  '/x/..%2f..%2fprivate.txt',
  '/link.txt',
  '/linked/private.txt',
  '/folder',
  '/empty/',
  '/other.html',
  '/app.js/more',
  '/%00',
  '/%ff',
  `/${'long'.repeat(100)}`,
])('nothing outside the folder is sent, and nothing that is not there: %s', async (where) => {
  const { folder, own, ask } = somePages();
  linkPage(path.join(own, 'link.txt'), path.join(folder, 'private.txt'));
  linkPage(path.join(own, 'linked'), folder);
  writePages(path.join(own, 'empty'), {});

  const answer = await ask(where);

  expect([answer.status, await answer.text()]).toEqual([404, 'Not Found']);
});

it('a newer page comes before the own one, and the own one where there is no newer', async () => {
  const { own, newer, folders, ask } = somePages();
  folders.splice(0, 1, path.join(newer, 'not there'), newer, own);

  expect(await (await ask('/')).text()).toBe('newer page');
  expect(await (await ask('/app.js')).text()).toBe('own code');
});

it('a page that the browser has is not sent again until it changes', async () => {
  const { own, ask } = somePages();
  const tag = (await ask('/')).headers.get('etag') ?? '';
  expect(tag).toMatch(/^".+"$/);
  for (const known of [tag, `"other", W/${tag}`, '*']) {
    const answer = await ask('/', { headers: { 'If-None-Match': known } });
    expect([answer.status, await answer.text(), answer.headers.get('etag')]).toEqual([304, '', tag]);
  }

  writePages(own, { 'index.html': 'new page' });

  const answer = await ask('/', { headers: { 'If-None-Match': tag } });
  expect([answer.status, await answer.text()]).toEqual([200, 'new page']);
});

it.each(['POST', 'PUT', 'DELETE'])('pages can only be read: %s', async (method) => {
  const answer = await somePages().ask('/', { method });

  expect([answer.status, answer.headers.get('allow')]).toEqual([405, 'GET, HEAD']);
});
