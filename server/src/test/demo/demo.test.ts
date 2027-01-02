import { Buffer } from 'node:buffer';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { expect, it, onTestFinished } from 'vitest';
import { ServerProcess } from '../serverProcess.ts';
import { temporaryFolder } from '../storedSession.ts';
import { startDemo } from './demo.ts';

interface Stored {
  readonly id: string;
  readonly name: string;
  readonly tags: readonly string[];
  readonly state: string;
  readonly created_at: string;
}

const MAIN = path.join(import.meta.dirname, 'main.ts');

async function openDemo() {
  const demo = await startDemo(temporaryFolder(), { port: 0 });
  onTestFinished(async () => {
    await demo.end();
  });
  const ask = async <T>(address: string, body?: object): Promise<T> => {
    const json = { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
    const init = body && { method: 'POST', ...(body instanceof FormData ? { body } : json) };
    const response = await fetch(`http://127.0.0.1:${String(demo.port)}${address}`, init);
    expect(response.ok, `${address}: ${String(response.status)}`).toBe(true);
    return (await response.json()) as T;
  };
  const until = async (session: string, state: string): Promise<void> => {
    const reading = new AbortController();
    const address = `http://127.0.0.1:${String(demo.port)}/api/sessions/${session}/events/stream`;
    const { body } = await fetch(address, { signal: reading.signal });
    const reader = body?.pipeThrough(new TextDecoderStream()).getReader();
    let told = '';
    for (let part = await reader?.read(); part?.value !== undefined; part = await reader?.read()) {
      told += part.value;
      if (told.includes(`\\"state\\":\\"${state}\\"`)) {
        reading.abort();
        return;
      }
    }
    throw new Error(`The session never was ${state}: ${told}`);
  };
  return { port: demo.port, ask, until };
}

type Ask = Awaited<ReturnType<typeof openDemo>>['ask'];

async function start(ask: Ask, prompt: string, source_ref: string | null = null): Promise<Stored> {
  const [project] = await ask<Stored[]>('/api/projects');
  return ask('/api/sessions', { project_id: project?.id, provider: 'codex', agent: 'coder', title: prompt, prompt, source_ref });
}

it('the demo starts a run from a task', async () => {
  const { ask } = await openDemo();
  const { id } = await ask<Stored>('/api/runs', { task: 'Add a note', tags: ['demo'] });
  expect(await ask<Stored[]>('/api/runs?kind=workflow')).toMatchObject([{ id, tags: ['demo'] }]);
});

it('the demo tells the real time, so a new link has not expired', async () => {
  const { ask } = await openDemo();
  const before = Date.now();
  const { created_at } = await ask<Stored>('/api/runs', { task: 'Add a note' });
  expect(Date.parse(created_at)).toBeGreaterThanOrEqual(before);
  expect(Date.parse(created_at)).toBeLessThanOrEqual(Date.now());
});

it('the demo shows its two projects', async () => {
  const { ask } = await openDemo();
  expect((await ask<Stored[]>('/api/projects')).map(({ name }) => name).sort()).toEqual(['Alpha', 'Beta']);
});

it.each([
  ['Wait for my reply', null, 'waiting_input'],
  ['Read the worktree', 'feature/demo', 'completed'],
  ['Read the worktree', 'main', 'failed'],
  ['Add a note', null, 'completed'],
] as const)('the demo answers the prompt %s from %s: %s', async (prompt, source_ref, state) => {
  const { ask, until } = await openDemo();
  const { id } = await start(ask, prompt, source_ref);
  await until(id, state);
  expect((await ask<Stored>(`/api/sessions/${id}`)).state).toBe(state);
});

it('the demo goes on after a reply', async () => {
  const { ask, until } = await openDemo();
  const { id } = await start(ask, 'Wait for my reply');
  await until(id, 'waiting_input');
  const { question_id } = await ask<{ question_id: number }>(`/api/sessions/${id}`);
  const form = new FormData();
  form.append('text', 'this one');
  form.append('question', String(question_id));
  await ask(`/api/sessions/${id}/reply`, form);
  await until(id, 'completed');
});

it('the demo captures a screenshot that can be opened', async () => {
  const { port, ask, until } = await openDemo();
  const { id } = await start(ask, 'Capture a screenshot');
  await until(id, 'completed');
  const artifacts = await ask<Stored[]>(`/api/sessions/${id}/artifacts`);
  expect(artifacts).toMatchObject([{ relative_path: 'capture.png', mime_type: 'image/png' }]);
  const image = await fetch(`http://127.0.0.1:${String(port)}/api/sessions/${id}/artifacts/${artifacts[0]?.id ?? ''}/content`);
  expect(
    Buffer.from(await image.arrayBuffer())
      .subarray(1, 4)
      .toString(),
  ).toBe('PNG');
});

it.each(['SIGINT', 'SIGTERM'] as const)('the demo as a program answers for its start and leaves nothing behind: %s', async (signal) => {
  const TMPDIR = temporaryFolder();
  const env = { ...process.env, TMPDIR, NIGHTDOKK_BACKEND_PORT: '0', NIGHTDOKK_START: 'this start' };
  const child = spawn(process.execPath, [MAIN], { env, stdio: ['ignore', 'ignore', 'pipe'] });
  onTestFinished(() => void child.kill('SIGKILL'));
  const program = new ServerProcess(child);
  await program.untilSaid('serves on');
  expect((await program.fetch('/api/health')).headers.get('x-nightdokk-start')).toBe('this start');
  expect(readdirSync(TMPDIR)).toHaveLength(1);
  child.kill(signal);
  await once(child, 'close');
  expect([child.exitCode, readdirSync(TMPDIR)]).toEqual([0, []]);
});
