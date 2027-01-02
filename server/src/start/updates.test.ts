import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { createApi } from '../api/app.ts';
import type { Executor } from '../core/executor.ts';
import { IMAGE_LABEL, imageLabel } from '../features/doctor/imageLabel.ts';
import { newLog, pretendClock } from '../test/devices.ts';
import { pretendCodeIn } from '../test/pretendCode.ts';
import { temporaryFolder } from '../test/storedSession.ts';
import { joinUpdates } from './updates.ts';

const STATUS = { update: null, commandRuns: false, supervised: true, startAgain: false, current: null, previous: null };

function codeFolder(): string {
  const code = temporaryFolder();
  for (const folder of ['scripts', 'containers']) mkdirSync(path.join(code, folder));
  writeFileSync(path.join(code, 'scripts/run.mjs'), `console.log('${JSON.stringify(STATUS)}');\n`);
  writeFileSync(path.join(code, 'containers/Containerfile'), 'FROM one\n');
  return code;
}

async function pageOf({ code, home, built, updates = 'on' }: { code: string; home: string; built: string; updates?: string }) {
  const asked: string[] = [];
  const isImageOld = (image: string, label: string): Promise<boolean> => {
    asked.push(image);
    return Promise.resolve(label !== built);
  };
  const joined = joinUpdates({
    executors: { of: () => ({ node: { isImageOld } }) as unknown as Executor },
    codeIn: pretendCodeIn,
    ready: Promise.resolve(),
    nodeId: 'node',
    environment: { NIGHTDOKK_UPDATES: updates },
    code,
    home,
    image: 'image',
    pageVersion: null,
    clock: pretendClock(),
    log: newLog(),
    stopping: new AbortController().signal,
  });
  await joined.versionRead;
  writeFileSync(path.join(code, 'containers/Containerfile'), 'FROM another, after a git pull\n');
  const api = createApi({ startId: '', log: newLog(), routes: joined.routes });
  const answer = await api.fetch(new Request('http://127.0.0.1/api/updates/installation'));
  return { asked, page: (await answer.json()) as { image_command: string | null; blocked: string | null } };
}

it.each([
  ['an old image, and the code is the project', 'old', 'itself', 'npm run image:build -- --here'],
  ['an old image, and the project is another folder', 'old', 'other', 'npm run image:build'],
  ['an image of the code that runs', 'current', 'itself', null],
])('the page learns how to build %s', async (_, image, project, command) => {
  const code = codeFolder();
  const built = image === 'old' ? `${IMAGE_LABEL}=other` : imageLabel(code);
  const { asked, page } = await pageOf({ code, home: project === 'itself' ? code : temporaryFolder(), built });
  expect(page.image_command).toBe(command);
  expect(asked).toEqual(['image']);
});

it.each(['off', ''])('a server that npm start did not start does not update itself: %j', async (updates) => {
  const code = codeFolder();
  const { page } = await pageOf({ code, home: code, built: 'other', updates });
  expect(page.blocked).toContain('run npm start');
  expect(page.image_command).toBeNull();
});
