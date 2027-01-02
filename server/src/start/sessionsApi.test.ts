import { expect, it, vi } from 'vitest';
import { ExecutorFailedError } from '../core/errors.ts';
import { create } from '../core/model.ts';
import { LimitWindow } from '../core/usage.ts';
import type { Providers } from '../core/providers.ts';
import { SqliteLimitRepository } from '../database/usage.ts';
import { pretendProvider } from '../test/pretendProvider.ts';
import { idOf } from '../test/samples.ts';
import { WholeServer } from '../test/wholeServer.ts';

const MISSING = `/api/sessions/${idOf(99)}`;

function answerTo(question: number): FormData {
  const form = new FormData();
  form.append('question', String(question));
  form.append('text', 'this file');
  return form;
}

async function thatAsks() {
  const nightdokk = await WholeServer.start();
  const session = await nightdokk.startSession();
  await nightdokk.says('id', 'wait');
  const { body } = await nightdokk.ask<{ state: string; question_id: number }>(`GET ${session.url}`);
  expect(body.state).toBe('waiting_input');
  return { nightdokk, ...session, reply: () => answerTo(body.question_id) };
}

it('lists the computer and counts the tokens of a session', async () => {
  const counts = { input_tokens: 10, output_tokens: 4, cache_read_tokens: 3, cache_write_tokens: 2 };
  const provider = {
    ...pretendProvider,
    parseStreamLine: (line: string) =>
      line.trim() === 'named usage'
        ? [{ kind: 'token_usage', model: 'test-model', counts, total_of: 'test-model' } as const]
        : pretendProvider.parseStreamLine(line),
  };
  const providers: Providers = new Map([['codex', provider]]);
  const nightdokk = await WholeServer.start({ providers });
  const { body: nodes } = await nightdokk.ask<{ id: string; capabilities: string[] }[]>('GET /api/nodes');
  expect(nodes).toMatchObject([{ name: 'local', transport: { kind: 'local' }, status: 'online' }]);
  expect(nodes[0]?.capabilities.toSorted()).toEqual(['cpu', 'xvfb']);

  const { url } = await nightdokk.startSession();
  await nightdokk.says('named usage', 'done');
  expect((await nightdokk.ask(`GET ${url}`)).body).toMatchObject({ state: 'completed', node_id: nodes[0]?.id });
  const { body } = await nightdokk.ask<{ by_model: unknown[]; totals: unknown }>(`GET ${url}/usage`);
  const unnamed = { model: null, input_tokens: 2, output_tokens: 1, cache_read_tokens: 0, cache_write_tokens: 0 };
  expect(body.by_model).toHaveLength(2);
  expect(body.by_model).toEqual(expect.arrayContaining([unnamed, { model: 'test-model', ...counts }]));
  expect(body.totals).toEqual({ input_tokens: 12, output_tokens: 5, cache_read_tokens: 3, cache_write_tokens: 2 });
  expect((await nightdokk.ask(`GET ${MISSING}/usage`)).status).toBe(404);
});

it('finds an ended session by its project, state and tag, and streams its events once', async () => {
  const nightdokk = await WholeServer.start();
  const other = await nightdokk.startSession({ tags: ['after'] });
  const { id, url, wanted } = await nightdokk.startSession({ tags: ['before'] });
  await nightdokk.says('id', 'progress', 'done');
  const { project_id } = wanted as { project_id: string };
  const found = await nightdokk.ask(`GET /api/sessions?project_id=${project_id}&state=completed&tag=before`);
  expect(found).toMatchObject({ status: 200, body: [{ id }] });
  for (const only of ['tag=before', 'state=completed'])
    expect((await nightdokk.ask(`GET /api/sessions?${only}`)).body, only).toMatchObject([{ id }]);
  expect((await nightdokk.ask('GET /api/sessions?tag=after')).body).toMatchObject([{ id: other.id }]);
  for (const none of ['tag=after&state=completed', `project_id=${idOf(99)}`])
    expect((await nightdokk.ask(`GET /api/sessions?${none}`)).body, none).toEqual([]);

  const { body: events } = await nightdokk.ask<string>(`GET ${url}/events/stream`);
  expect(events).toContain('"kind":"tool_call"');
  expect(events).toContain('completed');
  expect(events).not.toContain('"finished_at"');
  const last = [...events.matchAll(/^id: (\d+)$/gm)].at(-1)?.[1] ?? '';
  const goesOn = new Request(`http://127.0.0.1${url}/events/stream`, { headers: { 'last-event-id': last } });
  const rest = await nightdokk.answerOf(nightdokk.server.api.fetch(goesOn));
  expect(rest).toEqual({ status: 200, body: 'event: over\ndata: {}\n\n' });
});

it('cancels a session once, and a missing session is not found', async () => {
  const { nightdokk, url } = await thatAsks();
  expect((await nightdokk.ask(`POST ${url}/cancel`)).status).toBe(200);
  expect((await nightdokk.ask(`GET ${url}`)).body).toMatchObject({ state: 'cancelled' });
  expect((await nightdokk.ask(`POST ${url}/cancel`)).status).toBe(409);
  expect((await nightdokk.ask(`GET ${MISSING}`)).status).toBe(404);
});

it('an archive closes a session', async () => {
  const { nightdokk, url, reply } = await thatAsks();
  expect((await nightdokk.ask(`POST ${url}/archive`)).status).toBe(200);
  const { body } = await nightdokk.ask(`GET ${url}`);
  expect(body).toMatchObject({ state: 'waiting_input', archiving: false, archived_at: expect.any(String) as unknown });
  expect((await nightdokk.ask(`GET ${url}/events/stream`)).status).toBe(200);
  expect((await nightdokk.ask(`POST ${url}/reply`, reply())).status).toBe(409);
  expect((await nightdokk.ask(`POST ${url}/cancel`)).status).toBe(409);
  expect((await nightdokk.ask(`POST ${url}/archive`)).status).toBe(200);
  expect((await nightdokk.ask(`POST ${MISSING}/archive`)).status).toBe(404);
});

it('a pause no longer says when it resumes once an archive is accepted', async () => {
  const nightdokk = await WholeServer.start();
  const { id, url } = await nightdokk.startSession();
  await nightdokk.says('id', 'quota');
  const shown = async () => (await nightdokk.ask(`GET /api/runs/${id}`)).body;
  expect(await shown()).toMatchObject({ state: 'paused_limit', reason: { kind: 'usage_limit' }, archived_at: null });

  const { requests } = nightdokk.parts.executor;
  requests.isGone = true;
  expect((await nightdokk.ask(`POST ${url}/archive`)).body).toMatchObject({ archiving: true });
  expect(await shown()).toMatchObject({ state: 'paused_limit', reason: null, archiving: true, archived_at: null });
  requests.isGone = false;
  await nightdokk.pass(20);
  expect(await shown()).toMatchObject({
    state: 'paused_limit',
    reason: null,
    archiving: false,
    archived_at: expect.any(String) as unknown,
  });
});

const CANCELS = [
  { state: 'waiting_input', podman: 'is gone' },
  { state: 'running', podman: 'refuses' },
  { state: 'running', podman: 'is gone' },
] as const;

it.each(CANCELS)('a cancel is shown until Podman has carried it out: the session is $state, Podman $podman', async ({ state, podman }) => {
  const nightdokk = await WholeServer.start();
  const { id, url } = await nightdokk.startSession();
  const { requests, containers } = nightdokk.parts.executor;
  if (state === 'running') await nightdokk.saysAndWorksOn('id', 'tool');
  else await nightdokk.says('id', 'wait');
  const { question_id } = (await nightdokk.ask<{ question_id: number | null }>(`GET ${url}`)).body;
  const stop = vi.spyOn(nightdokk.parts.executor.of().containers, 'stop');
  if (podman === 'refuses') stop.mockRejectedValue(new ExecutorFailedError('podman stop failed'));
  else requests.isGone = true;
  for (const round of [1, 2])
    expect(await nightdokk.ask(`POST ${url}/cancel`), String(round)).toMatchObject({ status: 200, body: { cancelling: true } });
  expect((await nightdokk.ask(`GET /api/runs/${id}`)).body).toMatchObject({ state, reason: { kind: 'cancelling' }, question: null });
  expect((await nightdokk.ask(`POST ${url}/reply`, answerTo(question_id ?? 1))).status).not.toBe(200);
  if (state === 'running') expect(containers.running('container-1').info.exit_code).toBeNull();

  stop.mockRestore();
  requests.isGone = false;
  await nightdokk.pass(20);
  expect((await nightdokk.ask(`GET ${url}`)).body).toMatchObject({ state: 'cancelled', cancelling: false });
  expect(() => containers.running('container-1')).toThrow('does not run');
  expect((await nightdokk.ask(`POST ${url}/cancel`)).status).toBe(409);
});

it('a cancel during an answer is shown until the new container has stopped, and no other answer is taken', async () => {
  const { nightdokk, id, url, reply } = await thatAsks();
  const { containers: port } = nightdokk.parts.executor.of();
  const { containers } = nightdokk.parts.executor;
  const answered = Promise.withResolvers<undefined>();
  const start = port.start.bind(port);
  vi.spyOn(port, 'start').mockImplementation(async (container) => {
    await start(container);
    await answered.promise;
  });
  const stop = vi.spyOn(port, 'stop').mockRejectedValue(new ExecutorFailedError('podman stop failed'));
  const first = nightdokk.server.call('POST', `${url}/reply`, reply());
  await nightdokk.becomeQuiet();
  const shown = async () => (await nightdokk.ask(`GET /api/runs/${id}`)).body;
  expect(await shown()).toMatchObject({ state: 'waiting_input', reason: null });
  expect(containers.running('container-2').info.exit_code).toBeNull();

  expect(await nightdokk.ask(`POST ${url}/cancel`)).toMatchObject({ status: 200, body: { cancelling: true } });
  expect(await shown()).toMatchObject({ state: 'waiting_input', reason: { kind: 'cancelling' }, question: null });
  answered.resolve(undefined);
  await nightdokk.becomeQuiet();
  const late = await nightdokk.answerOf(await first);
  expect(late).toMatchObject({ status: 200, body: { state: 'waiting_input', cancelling: true } });
  expect(stop).toHaveBeenCalledWith('container-2');
  expect(containers.running('container-2').info.exit_code).toBeNull();
  expect(await shown()).toMatchObject({ state: 'waiting_input', reason: { kind: 'cancelling' }, question: null });
  expect((await nightdokk.ask(`POST ${url}/reply`, reply())).status).toBe(409);

  stop.mockRestore();
  await nightdokk.pass(20);
  expect((await nightdokk.ask(`GET ${url}`)).body).toMatchObject({ state: 'cancelled', cancelling: false });
  expect(() => containers.running('container-2')).toThrow('does not run');
  expect(() => containers.running('container-3')).toThrow('does not run');
});

it('a limit that an agent runs into replaces the number measured before', async () => {
  const nightdokk = await WholeServer.start();
  const measured = create(LimitWindow, {
    provider: 'codex',
    account_id: 'default',
    window_kind: '5h',
    remaining_pct: 42,
    source: 'provider_telemetry',
    updated_at: nightdokk.parts.clock.now(),
  });
  new SqliteLimitRepository(nightdokk.server.database).upsertLimit(measured);
  expect((await nightdokk.ask('GET /api/limits')).body).toMatchObject([{ remaining_pct: 42 }]);
  await nightdokk.startSession();
  await nightdokk.says('id', 'quota');
  const expected = { provider: 'codex', window_kind: '5h', remaining_pct: 0, source: 'rate_limit_signal' };
  const { body } = await nightdokk.ask<{ resets_at: string }[]>('GET /api/limits');
  expect(body).toEqual([expect.objectContaining(expected)]);
  expect(Date.parse(body[0]?.resets_at ?? '')).toBe(Date.parse('2026-12-11T00:05:00Z'));
});

it('a project with a session cannot be deleted', async () => {
  const nightdokk = await WholeServer.start();
  const { url, wanted } = await nightdokk.startSession();
  await nightdokk.says('done');
  const project = `/api/projects/${(wanted as { project_id: string }).project_id}`;
  const refused = await nightdokk.ask<{ detail: string }>(`DELETE ${project}`);
  expect(refused.status).toBe(409);
  expect(refused.body.detail).toContain('dependent records');
  expect((await nightdokk.ask(`GET ${project}`)).status).toBe(200);
  expect((await nightdokk.ask(`GET ${url}`)).status).toBe(200);
});
