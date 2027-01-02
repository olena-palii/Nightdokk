import { once } from 'node:events';
import { chmodSync, existsSync, readFileSync, watch, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it, onTestFinished } from 'vitest';
import { git } from '../test/realExecutor.ts';
import { ServerPlace } from '../test/serverProcess.ts';
import { temporaryFolder } from '../test/storedSession.ts';
import { startNewServer } from '../test/stories/newServer.ts';
import { playStory } from '../test/stories/playStory.ts';
import { readStory } from '../test/stories/story.ts';

const NEEDS_SIGN_IN = `#!/bin/sh
echo "$*" >> "$(dirname "$0")/gh-asked"
exit 4
`;

const answersTo = async (environment: Record<string, string>): Promise<unknown[]> => {
  const story = readStory('github-a-comment-answered-without-a-commit');
  const played = await playStory(story, temporaryFolder(), (parts) => startNewServer(parts, environment));
  const requests = played.flatMap((step) => step.requests as { answer?: { text: string | null } }[]);
  return requests.flatMap(({ answer }) => (answer === undefined ? [] : [answer.text]));
};

it('an answer with a phrase from the list of the owner does not go to GitHub', { timeout: 30_000 }, async () => {
  const list = path.join(temporaryFolder(), 'phrases.txt');
  writeFileSync(list, 'the page needs\n');
  expect(await answersTo({ NIGHTDOKK_FORBIDDEN_PHRASES: list })).toEqual([null]);
  writeFileSync(list, 'another phrase\n');
  expect(await answersTo({ NIGHTDOKK_FORBIDDEN_PHRASES: list })).toEqual(['Yes, because the page needs it']);
});

it('the served Nightdokk asks GitHub before it starts a run, and stops while the run waits', { timeout: 30_000 }, async () => {
  const place = new ServerPlace();
  git(place.home, 'remote', 'add', 'origin', 'https://github.com/someone/project.git');
  const programs = path.join(place.folder, 'bin');
  const [gh, asked] = [path.join(programs, 'gh'), path.join(programs, 'gh-asked')];
  writeFileSync(gh, NEEDS_SIGN_IN);
  chmodSync(gh, 0o755);
  const changes = watch(programs);
  onTestFinished(() => changes.close());
  const server = await place.start();

  const response = await server.post('/api/runs', { task: 'Add a button' });
  const { id } = (await response.json()) as { id: string };
  const said = (): string => (existsSync(asked) ? readFileSync(asked, 'utf8') : '');
  while (!said().endsWith('\n')) await once(changes, 'change');

  expect(said()).toContain(`branch=nightdokk/${id}`);
  expect(await (await server.fetch(`/api/runs/${id}`)).json()).toMatchObject({ state: 'queued', session_ids: [] });
  server.child.kill('SIGTERM');
  expect(await server.ended()).toBe('SIGTERM');
  expect(server.said('ERROR'), server.lines.join('\n')).toBe(false);
});
