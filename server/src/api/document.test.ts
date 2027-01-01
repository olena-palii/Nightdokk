import { createRoute, z } from '@hono/zod-openapi';
import { expect, it } from 'vitest';
import { newRoutes } from './app.ts';
import { answer, jsonBody, named, numberFromText, operation, orNull, reference } from './describe.ts';
import { apiDocument } from './document.ts';

const INFO = { title: 'Test', version: '1' };

function documentOf(asked: z.ZodType, answered: z.ZodType) {
  const routes = newRoutes();
  const route = createRoute({
    ...operation({ name: 'change', method: 'put', path: '/api/things/{thing_id}' }),
    request: { body: jsonBody(asked) },
    responses: { 200: answer(answered) },
  });
  routes.openapi(route, (c) => c.json({}, 200));
  return apiDocument(routes, INFO);
}

it('the name of an operation is made as in Python', () => {
  expect(operation({ name: 'change', method: 'put', path: '/api/things/{thing_id}' }).operationId).toBe('change_api_things__thing_id__put');
});

it('a field with a default is always in an answer, and may be left out of a request', () => {
  const Asked = named('AskedThing', z.strictObject({ tag: z.string().default('') }));
  const Answered = named('AnsweredThing', z.object({ tag: z.string().default('') }));

  expect(documentOf(Asked, Answered)).toMatchObject({
    paths: { '/api/things/{thing_id}': { put: { requestBody: { required: true } } } },
    components: {
      schemas: {
        AskedThing: { type: 'object', properties: { tag: { type: 'string', default: '' } }, additionalProperties: false },
        AnsweredThing: { type: 'object', properties: { tag: { type: 'string', default: '' } }, required: ['tag'] },
      },
    },
  });
});

it('a value that may be null is described as in Python, in a query and directly in an answer', () => {
  const State = named('ThingState', z.enum(['new', 'old']));
  const routes = newRoutes();
  const route = createRoute({
    ...operation({ name: 'find', method: 'get', path: '/api/things' }),
    request: {
      query: z.object({
        id: orNull(z.guid()).optional(),
        state: orNull(State).optional(),
        limit: numberFromText(z.int().max(9).default(5)),
      }),
    },
    responses: { 200: answer(orNull(State)) },
  });
  routes.openapi(route, (c) => c.json(null, 200));
  const STATE_OR_NULL = { anyOf: [{ $ref: '#/components/schemas/ThingState' }, { type: 'null' }] };

  const { paths } = apiDocument(routes, INFO) as { paths: Record<string, unknown> };

  expect(paths['/api/things']).toMatchObject({
    get: {
      parameters: [
        { name: 'id', in: 'query', required: false, schema: { anyOf: [{ type: 'string', format: 'uuid' }, { type: 'null' }] } },
        { name: 'state', in: 'query', required: false, schema: STATE_OR_NULL },
        { name: 'limit', in: 'query', required: false, schema: { type: 'integer', maximum: 9, default: 5 } },
      ],
      responses: { 200: { content: { 'application/json': { schema: STATE_OR_NULL } } } },
    },
  });
});

it('one name for two different shapes is refused', () => {
  const Thing = named('TwofoldThing', z.strictObject({ tag: z.string().default('') }));

  expect(() => documentOf(Thing, Thing)).toThrow('TwofoldThing differs between a request and an answer');
});

it('a schema without a name cannot be referred to', () => {
  expect(() => reference(z.string())).toThrow('needs a name');
});
