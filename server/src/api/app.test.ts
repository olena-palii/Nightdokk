import { expect, it } from 'vitest';
import { ContainerNotStoppedError, InvalidValueError, NodeUnavailableError, NotFoundError, StoppingError } from '../core/errors.ts';
import { pretendApi } from '../test/api.ts';
import { ID, idOf } from '../test/samples.ts';

const ACKNOWLEDGE = `/api/sessions/${ID}/stop/acknowledge`;

const post = (body: string | Uint8Array<ArrayBuffer>, type = 'application/json') => ({
  method: 'POST',
  body,
  headers: { 'Content-Type': type },
});

it('health endpoint returns status and flags', async () => {
  const response = await pretendApi().app.request('/api/health');

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ status: 'ok', version: '1.2.3', flags: { audio_notifications: false } });
});

it('every answer names the start of the server, also an error', async () => {
  const { app, actions } = pretendApi();
  actions.acknowledgeStop.mockImplementation(() => {
    throw new TypeError('a mistake in the code');
  });
  const answers = [
    await app.request('/api/health'),
    await app.request('/nowhere'),
    await app.request(ACKNOWLEDGE, post('{}')),
    await app.request(ACKNOWLEDGE, post('{"number":1}')),
  ];

  expect(answers.map(({ status }) => status)).toEqual([200, 404, 422, 500]);
  expect(answers.map(({ headers }) => headers.get('x-nightdokk-start'))).toEqual(Array(4).fill('this start'));
});

it('HEAD on a path of GET answers without a body', async () => {
  const response = await pretendApi().app.request('/api/health', { method: 'HEAD' });

  expect([response.status, await response.text()]).toEqual([200, '']);
});

it('an unknown path answers as the pages expect', async () => {
  expect(await (await pretendApi().app.request('/nowhere')).json()).toEqual({ detail: 'Not Found' });
});

it('a mistake in the code is logged and its text is not shown', async () => {
  const { app, actions, log } = pretendApi();
  const mistake = new TypeError('a mistake in the code');
  actions.acknowledgeStop.mockImplementation(() => {
    throw mistake;
  });

  const response = await app.request(ACKNOWLEDGE, post('{"number":1}'));

  expect(await response.text()).toBe('Internal Server Error');
  expect(log.error).toHaveBeenCalledExactlyOnceWith(`POST ${ACKNOWLEDGE} failed`, mistake);
});

it.each<[Error, number, string]>([
  [new NotFoundError('no session'), 404, 'no session'],
  [new InvalidValueError('no stop'), 409, 'no stop'],
  [new StoppingError(), 503, 'Nightdokk is stopping, so no session can start'],
  [new NodeUnavailableError(), 503, 'Podman is not responding'],
  [new ContainerNotStoppedError(new Error('busy')), 503, 'The container did not stop: busy'],
])('the error %s answers with its status and words', async (error, status, detail) => {
  const { app, actions, log } = pretendApi();
  actions.acknowledgeStop.mockImplementation(() => {
    throw error;
  });

  const response = await app.request(ACKNOWLEDGE, post('{"number":1}'));

  expect([response.status, await response.json()]).toEqual([status, { detail }]);
  expect(log.error).not.toHaveBeenCalled();
});

it('an action gets what was sent and answers with the session', async () => {
  const { app, actions, world } = pretendApi();

  const response = await app.request(ACKNOWLEDGE, post('{"number":3}'));

  expect(actions.acknowledgeStop).toHaveBeenCalledExactlyOnceWith(ID, 3);
  expect(await response.json()).toEqual({ ...world.session, pr_url: null });
});

it.each([
  ['a wrong body', ACKNOWLEDGE, '{"number":0}', [[['body', 'number'], 0]]],
  ['a field that does not exist', ACKNOWLEDGE, '{"number":1,"more":1}', [[['body'], { number: 1, more: 1 }]]],
  [
    'two mistakes',
    ACKNOWLEDGE,
    '{"number":"1","more":1}',
    [
      [['body', 'number'], '1'],
      [['body'], { number: '1', more: 1 }],
    ],
  ],
  ['a wrong id', '/api/sessions/one/stop/acknowledge', '{"number":1}', [[['path', 'session_id'], 'one']]],
])('%s is refused with the place and words of each mistake', async (_case, path, body, mistakes) => {
  const { app, actions } = pretendApi();

  const response = await app.request(path, post(body));

  expect(response.status).toBe(422);
  const { detail } = (await response.json()) as { detail: { loc: unknown; msg: string; type: string; input: unknown }[] };
  expect(detail.map(({ loc, input }) => [loc, input])).toEqual(mistakes);
  expect(detail.every(({ msg, type }) => msg.length > 0 && type.length > 0)).toBe(true);
  expect(actions.acknowledgeStop).not.toHaveBeenCalled();
});

it.each([
  ['JSON that is not UTF-8', post(new Uint8Array([0x7b, 0x22, 0xff, 0x22, 0x3a, 0x31, 0x7d])), 400],
  ['broken JSON', post('{"number":'), 400],
  ['JSON without a type', { method: 'POST', body: new TextEncoder().encode('{"number":1}') }, 415],
  ['JSON sent as text, as a page of another site could', post('{"number":1}', 'text/plain'), 415],
])('%s is refused', async (_case, init, status) => {
  const { app, actions } = pretendApi();

  const response = await app.request(ACKNOWLEDGE, init);

  expect(response.status).toBe(status);
  expect(await response.json()).toEqual({ detail: expect.any(String) as string });
  expect(actions.acknowledgeStop).not.toHaveBeenCalled();
});

it('a page that leaves while it sends JSON is no mistake of the server', async () => {
  const { app, actions, log } = pretendApi();
  const cutOff = new ReadableStream({
    pull: (controller) => controller.error(new Error('aborted')),
  });
  const request = new Request(`http://localhost${ACKNOWLEDGE}`, {
    method: 'POST',
    body: cutOff,
    headers: { 'Content-Type': 'application/json' },
    duplex: 'half',
  });

  expect((await app.request(request)).status).toBe(400);
  expect(actions.acknowledgeStop).not.toHaveBeenCalled();
  expect(log.error).not.toHaveBeenCalled();
});

it('an id in capital letters finds the same session', async () => {
  const { app, actions, world } = pretendApi();
  const id = idOf(1).replace('0000-0000', '000a-0000');
  world.session = { ...world.session, id };

  await app.request(`/api/sessions/${id.toUpperCase()}/stop/acknowledge`, post('{"number":1}'));

  expect(actions.acknowledgeStop).toHaveBeenCalledExactlyOnceWith(id, 1);
});
