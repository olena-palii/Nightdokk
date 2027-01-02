import { statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { temporaryFolder } from '../../test/storedSession.ts';
import { LinkSocket } from './linkSocket.ts';

it('a link socket left behind does not stop the next share', async () => {
  const folder = path.join(temporaryFolder(), 'new/links');
  const file = path.join(folder, 'links.sock');
  const links = new LinkSocket(file);
  expect(await links.ask()).toBeNull();
  const first = await links.open(() => 'first');
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- the folder of this test
  expect(statSync(folder).mode & 0o777).toBe(0o700);
  first.close();
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- the folder of this test
  writeFileSync(file, '');
  expect(await links.ask()).toBeNull();

  let count = 0;
  const running = await links.open(() => `link ${String((count += 1))} ї`);

  expect([await links.ask(), await links.ask()]).toEqual(['link 1 ї', 'link 2 ї']);
  running.close();
  links.remove();
  links.remove();
  expect(await links.ask()).toBeNull();
});
