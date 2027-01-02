import { expect, it } from 'vitest';
import { ApprovalNotAppliedError } from '../core/approvals.ts';
import { InvalidValueError, NodeUnavailableError, NotFoundError, StoppingError } from '../core/errors.ts';
import { ID, idOf } from '../test/samples.ts';
import { storedApi } from '../test/storedApi.ts';
import { aRun, storedRuns } from '../test/storedRuns.ts';

const RUN = `/api/runs/${idOf(2)}`;
const KEY = '0A1B2C3D-0000-4000-8000-00000000000F';

it('the response is the run as listed', async () => {
  const stored = storedRuns();
  const { ask, post, runActions } = storedApi(stored.database);
  runActions.start.mockImplementation(() => {
    stored.runs.createRun(aRun(2), ['a']);
    return Promise.resolve(aRun(2));
  });

  const { status, body } = await post('/api/runs', { task: ' Fix it ', tags: ['a', ' a '], key: KEY });

  expect({ status, body }).toEqual({ status: 201, body: (await ask(RUN)).body });
  expect(body).toMatchObject({ id: idOf(2), kind: 'workflow', tags: ['a'] });
  expect(runActions.start).toHaveBeenCalledExactlyOnceWith(' Fix it ', ['a', ' a '], KEY.toLowerCase());
});

it('the key of a run may come without dashes, as the pages send it', async () => {
  const { post, runActions } = storedApi(storedRuns(2).database);
  runActions.start.mockResolvedValue(aRun(2));

  expect((await post('/api/runs', { task: 'Fix it', key: KEY.replaceAll('-', '') })).status).toBe(201);
  expect(runActions.start).toHaveBeenCalledWith('Fix it', [], KEY.toLowerCase());
});

it('a page finds the run of its key after a failed start', async () => {
  const stored = storedRuns(2);
  stored.runs.updateRun(aRun(2, { state: 'failed' }));
  const { ask } = storedApi(stored.database);

  expect(await ask(`/api/runs/${idOf(2).replaceAll('-', '')}`)).toMatchObject({ status: 200, body: { id: idOf(2), state: 'failed' } });
});

it('a run needs no tags and no key', async () => {
  const { post, runActions } = storedApi(storedRuns(2).database);
  runActions.start.mockResolvedValue(aRun(2));

  for (const body of [{ task: 'Fix it' }, { task: 'Fix it', key: null }]) expect((await post('/api/runs', body)).status).toBe(201);
  expect(runActions.start.mock.calls).toEqual([
    ['Fix it', [], null],
    ['Fix it', [], null],
  ]);
});

it('a task of 20000 characters is accepted', async () => {
  const { post, runActions } = storedApi(storedRuns(2).database);
  runActions.start.mockResolvedValue(aRun(2));

  expect((await post('/api/runs', { task: '🙂'.repeat(20_000) })).status).toBe(201);
});

it.each([
  {},
  { task: '' },
  { task: 'x'.repeat(20_001) },
  { task: 1 },
  { task: 'Fix it', tags: 'a' },
  { task: 'Fix it', tags: null },
  { task: 'Fix it', key: 'first' },
  { task: 'Fix it', more: 1 },
])('a start with %j is refused', async (body) => {
  const { post, runActions } = storedApi(storedRuns().database);

  expect((await post('/api/runs', body)).status).toBe(422);
  expect(runActions.start).not.toHaveBeenCalled();
});

it.each<[Error, number]>([
  [new InvalidValueError('The task must not be empty'), 422],
  [new NotFoundError('Nightdokk has no project to run in'), 409],
  [new NodeUnavailableError(), 503],
  [new StoppingError(), 503],
])('a run that cannot start: %s', async (error, status) => {
  const { post, runActions } = storedApi(storedRuns().database);
  runActions.start.mockRejectedValue(error);

  expect(await post('/api/runs', { task: 'Fix it' })).toEqual({ status, body: { detail: error.message } });
});

it('an approval names the step that it approves and answers the run after it', async () => {
  const stored = storedRuns(2);
  const { post, runActions } = storedApi(stored.database);
  runActions.approve.mockImplementation(() => {
    const done = aRun(2, { state: 'completed' });
    stored.runs.updateRun(done);
    return Promise.resolve(done);
  });

  expect(await post(`${RUN}/approve`, { session_id: idOf(3) })).toMatchObject({ status: 200, body: { id: idOf(2), state: 'completed' } });
  expect(runActions.approve).toHaveBeenCalledExactlyOnceWith(idOf(2), idOf(3));
});

it.each([undefined, {}, { session_id: null }, { session_id: 'latest' }, { step_id: 'plan' }, { session_id: ID, more: 1 }])(
  'an approval that names no attempt is invalid: %j',
  async (body) => {
    const { post, runActions } = storedApi(storedRuns(2).database);

    expect((await post(`${RUN}/approve`, body)).status).toBe(422);
    expect(runActions.approve).not.toHaveBeenCalled();
  },
);

it.each<[Error, number]>([
  [new NotFoundError('Run not found'), 404],
  [new ApprovalNotAppliedError('The run could not move on yet, so approve it again'), 409],
  [new NodeUnavailableError(), 503],
  [new StoppingError(), 503],
])('an approval that cannot be applied: %s', async (error, status) => {
  const { post, runActions } = storedApi(storedRuns(2).database);
  runActions.approve.mockRejectedValue(error);

  expect(await post(`${RUN}/approve`, { session_id: ID })).toEqual({ status, body: { detail: error.message } });
});

it('a cancelled run is answered as it is after that', async () => {
  const stored = storedRuns(2);
  const { post, runActions } = storedApi(stored.database);
  runActions.cancel.mockImplementation(() => {
    const cancelled = aRun(2, { state: 'cancelled' });
    stored.runs.updateRun(cancelled);
    return Promise.resolve(cancelled);
  });

  expect(await post(`${RUN}/cancel`)).toMatchObject({ status: 200, body: { id: idOf(2), state: 'cancelled' } });
  expect(runActions.cancel).toHaveBeenCalledExactlyOnceWith(idOf(2));
});

it('a single session is not cancelled as a run', async () => {
  const { post, runActions } = storedApi(storedRuns().database);

  expect(await post(`/api/runs/${ID}/cancel`)).toEqual({
    status: 409,
    body: { detail: 'Cancel a single session with POST /api/sessions/{id}/cancel' },
  });
  expect(runActions.cancel).not.toHaveBeenCalled();
});

it('a run that is completed or unknown cannot be cancelled', async () => {
  const { post, runActions } = storedApi(storedRuns(2).database);
  runActions.cancel.mockRejectedValue(new InvalidValueError('The run is completed, so it cannot be cancelled'));

  expect((await post(`${RUN}/cancel`)).status).toBe(409);
  expect((await post(`/api/runs/${idOf(9)}/cancel`)).status).toBe(404);
  expect(runActions.cancel).toHaveBeenCalledOnce();
});
