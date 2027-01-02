import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { execPath } from 'node:process';
import { beforeEach, expect, it } from 'vitest';
import { NodeUnavailableError } from '../core/errors.ts';
import { git, programsOnPath, repository, startedNode, withoutOwnGitSettings } from '../test/realExecutor.ts';
import { ID, idOf } from '../test/samples.ts';

const SLOW = 60_000;
const PROJECT = { id: ID, folder: 'owner' } as const;
const SESSION = { kind: 'session', id: idOf(2) } as const;
const WORK = { project: PROJECT, workspace: SESSION, branch: 'nightdokk/work' };

const SEARCH = `#!${execPath}
const { globSync, readFileSync, writeFileSync } = require('node:fs');
const found = globSync(process.argv[3] + '/*/text').flatMap((file) => {
  const lines = readFileSync(file, 'utf8').split('\\n');
  const at = (rule, isMeant) => lines.flatMap((line, index) => (isMeant(line) ? [{ RuleID: rule, StartLine: index + 1, File: file }] : []));
  const secrets = at('found', (line) => line.startsWith('SECRET'));
  return [...secrets, ...at('repaired', (line) => line.endsWith('\ufffd')), { RuleID: 'proof', StartLine: lines.length, File: file }];
});
writeFileSync(process.argv[process.argv.indexOf('--report-path') + 1], JSON.stringify(found));
`;

beforeEach(withoutOwnGitSettings);

async function searching() {
  const programs = programsOnPath({ gitleaks: SEARCH });
  const installer = path.join(programs, 'installer');
  writeFileSync(path.join(programs, 'node'), `#!/bin/sh\necho '${programs}/gitleaks'\n`, { mode: 0o755 });
  const node = await startedNode(undefined, undefined, { gitleaksInstaller: installer });
  while (!(await node.secrets.isReady()));
  return node;
}

it('searches what the branch of a session adds, and names the commit', { timeout: SLOW }, async () => {
  const { secrets, projects, workspaces, data } = await searching();
  await expect(secrets.findInBranch({ ...WORK, limit: 5 })).rejects.toBeInstanceOf(NodeUnavailableError);
  await projects.setFolder({ id: ID, folder: repository(), worktrees: null });
  await workspaces.clone({ ...WORK, worktree: null });
  const workspace = path.join(data, 'sessions', SESSION.id, 'workspace');
  writeFileSync(path.join(workspace, 'keys'), 'plain\nSECRET one\nSECRET two\n');
  git(workspace, 'add', '.');
  git(workspace, 'commit', '-q', '-m', 'add keys');
  const head = git(workspace, 'rev-parse', 'HEAD');
  const where = (line: number): string => `keys:${String(line)} (commit ${head.slice(0, 8)})`;

  const first = { rule: 'found', where: where(2) };
  await expect(secrets.findInBranch({ ...WORK, limit: 5 })).resolves.toEqual({
    head,
    secrets: [first, { rule: 'found', where: where(3) }],
  });
  await expect(secrets.findInBranch({ ...WORK, limit: 1 })).resolves.toEqual({ head, secrets: [first] });
});

it('searches texts, also one with half of a surrogate pair', { timeout: SLOW }, async () => {
  const { secrets } = await searching();
  const text = (text: string) => ({ where: 'an answer', text, path: null });

  const found = { rule: 'found', where: 'an answer' };
  const repaired = { rule: 'repaired', where: 'an answer' };

  await expect(secrets.findInTexts([text('nothing')])).resolves.toEqual([]);
  await expect(secrets.findInTexts([text('nothing \ud800')])).resolves.toEqual([repaired]);
  await expect(secrets.findInTexts([text('SECRET \ud800')])).resolves.toEqual([found, repaired]);
});

it('is not ready without its program, and never says that it found nothing', { timeout: SLOW }, async () => {
  const { secrets } = await startedNode();
  const refusal = { name: 'SearchNotReadyError', message: 'The search for secrets is not installed' };

  await expect(secrets.isReady()).resolves.toBe(false);
  await expect(secrets.findInTexts([])).rejects.toMatchObject(refusal);
  await expect(secrets.findInBranch({ ...WORK, project: { id: ID, folder: 'copy' }, limit: 1 })).rejects.toMatchObject(refusal);
});
