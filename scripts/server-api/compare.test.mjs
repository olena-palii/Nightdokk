import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareApis, withServerParts } from './compare.mjs';

const api = (limit, extra = {}) => ({
  paths: { '/api/a': { get: { operationId: 'a', responses: { 200: { $ref: '#/components/schemas/A' } } } }, ...extra },
  components: {
    schemas: { A: { type: 'object', title: 'A', properties: { title: { type: 'string', maxLength: limit } }, required: ['title'] } },
  },
});
const other = { '/api/b': { post: { operationId: 'b' } } };

test('the same API has no problem, and a title is only text', () => {
  const server = api(5);
  delete server.components.schemas.A.title;
  assert.deepEqual(compareApis(api(5), server, []), []);
});

test('another limit of a field is found, also of a field with the name title', () => {
  assert.deepEqual(compareApis(api(5), api(6), []), ['A > properties > title > maxLength: Python has 5, the server has 6']);
});

test('another operation is found', () => {
  const server = api(5);
  server.paths['/api/a'].get.operationId = 'z';
  assert.deepEqual(compareApis(api(5), server, []), ['GET /api/a > operationId: Python has "a", the server has "z"']);
});

test('a missing path needs a line in the list', () => {
  const python = api(5, other);
  assert.deepEqual(compareApis(python, api(5), []), ['POST /api/b: the server does not have it']);
  assert.deepEqual(compareApis(python, api(5), ['POST /api/b']), []);
});

test('the list gets shorter when a path arrives or leaves Python', () => {
  const both = api(5, other);
  assert.deepEqual(compareApis(both, both, ['POST /api/b']), ['POST /api/b: no longer missing, remove it from the list']);
  assert.deepEqual(compareApis(api(5), api(5), ['POST /api/b']), [
    'POST /api/b: in the list of missing paths, but Python does not have it',
  ]);
});

test('a path that Python does not have is found', () => {
  assert.deepEqual(compareApis(api(5), api(5, other), []), ['POST /api/b: Python does not have it']);
});

test('the parts of the server replace those of Python, and the rest stays', () => {
  const merged = withServerParts(api(5, other), api(6));
  assert.deepEqual(Object.keys(merged.paths), ['/api/a', '/api/b']);
  assert.equal(merged.components.schemas.A.properties.title.maxLength, 6);
});
