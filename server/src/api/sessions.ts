import { readFile } from 'node:fs/promises';
import { createRoute, type OpenAPIHono, z } from '@hono/zod-openapi';
import { HTTPException } from 'hono/http-exception';
import type { ReplyFile, SessionActions } from '../app/sessions.ts';
import {
  InvalidValueError,
  NodeMismatchError,
  NotFoundError,
  ProjectNotFoundError,
  UnknownProviderError,
  UnknownSourceRefError,
} from '../core/errors.ts';
import { Id } from '../core/ids.ts';
import { newRoutes } from './app.ts';
import { answer, INVALID_INPUT, jsonBody, named, numberFromText, operation, orNull, reference } from './describe.ts';
import { httpErrors, MISSING_OR_REFUSED, readInput, UNAVAILABLE } from './errors.ts';
import { type UploadedFile, withForm } from './forms.ts';
import { lastEventId, type LiveEventParts, streamEvents } from './liveEvents.ts';
import { answerOf, SessionAnswer } from './sessionSchemas.ts';
import { DomainEvent } from '../core/events.ts';

const MAX_REPLY_UPLOAD_BYTES = 25 * 1024 * 1024;

export interface SessionParts extends LiveEventParts {
  readonly actions: Pick<SessionActions, 'create' | 'reply' | 'cancel' | 'archive' | 'acknowledgeStop'>;
}

const ofSession = z.object({ session_id: Id });

const AcknowledgeStop = named('AcknowledgeStop', z.strictObject({ number: z.int().min(1) }));

const CreateSessionRequest = named(
  'CreateSessionRequest',
  z.strictObject({
    project_id: Id,
    node_id: orNull(Id).optional(),
    title: z.string().min(1),
    provider: z.enum(['claude', 'codex', 'antigravity']),
    agent: z.string().min(1),
    mode: z.literal('autonomous').default('autonomous'),
    prompt: z.string().min(1),
    tags: z.array(z.string()).default([]),
    needs_graphics: z.boolean().default(false),
    source_ref: z.string().min(1).nullable().optional(),
  }),
);

const createSession = createRoute({
  ...operation({ name: 'create_session', method: 'post', path: '/api/sessions' }),
  request: { body: jsonBody(CreateSessionRequest) },
  responses: { 201: answer(SessionAnswer), ...INVALID_INPUT },
});

const cancel = createRoute({
  ...operation({ name: 'cancel', method: 'post', path: '/api/sessions/{session_id}/cancel' }),
  request: { params: ofSession },
  responses: { 200: answer(SessionAnswer), ...INVALID_INPUT },
});

const archive = createRoute({
  ...operation({ name: 'archive', method: 'post', path: '/api/sessions/{session_id}/archive' }),
  request: { params: ofSession },
  responses: { 200: answer(SessionAnswer), ...INVALID_INPUT },
});

const acknowledgeStop = createRoute({
  ...operation({ name: 'acknowledge_stop', method: 'post', path: '/api/sessions/{session_id}/stop/acknowledge' }),
  request: { params: ofSession, body: jsonBody(AcknowledgeStop) },
  responses: { 200: answer(SessionAnswer), ...INVALID_INPUT },
});

const stream = createRoute({
  ...operation({ name: 'stream', method: 'get', path: '/api/sessions/{session_id}/events/stream' }),
  request: { params: ofSession },
  responses: {
    200: {
      description: 'Successful Response',
      content: { 'text/event-stream': { schema: { ...reference(DomainEvent), type: 'string' } } },
    },
    ...INVALID_INPUT,
  },
});

const replyOperation = operation({ name: 'reply', method: 'post', path: '/api/sessions/{session_id}/reply' });
const ReplyFields = z.object({ question: numberFromText(z.int().min(1)), text: z.string() });
const ReplyForm = named(`Body_${replyOperation.operationId}`, ReplyFields.extend({ files: z.array(z.file()).nullable().optional() }));

const reply = createRoute({
  ...replyOperation,
  request: { params: ofSession, body: { required: true, content: { 'multipart/form-data': { schema: reference(ReplyForm) } } } },
  responses: { 200: answer(SessionAnswer), ...INVALID_INPUT },
});

async function read({ name, mime_type, path }: UploadedFile): Promise<ReplyFile> {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- withForm made this path
  return { name, mime_type, content: await readFile(path) };
}

export function sessionRoutes(parts: SessionParts): OpenAPIHono {
  const { sessions, actions } = parts;
  const routes = newRoutes();
  const checkExists = (sessionId: string) => httpErrors([[NotFoundError, 404]], () => sessions.getSession(sessionId));

  routes.openapi(createSession, async (c) => {
    const { node_id = null, source_ref = null, ...wanted } = c.req.valid('json');
    const session = await httpErrors(
      [
        [[NodeMismatchError, UnknownProviderError, UnknownSourceRefError], 422],
        [ProjectNotFoundError, 404],
        [UNAVAILABLE, 503],
      ],
      () => actions.create({ ...wanted, node_id, source_ref }),
    );
    return c.json(answerOf(session), 201);
  });

  routes.openapi(cancel, async (c) => {
    const { session_id } = c.req.valid('param');
    const session = await httpErrors(MISSING_OR_REFUSED, () => actions.cancel(session_id));
    return c.json(answerOf(session), 200);
  });

  routes.openapi(archive, async (c) => {
    const { session_id } = c.req.valid('param');
    const session = await httpErrors(MISSING_OR_REFUSED, () => actions.archive(session_id));
    return c.json(answerOf(session), 200);
  });

  routes.openapi(acknowledgeStop, async (c) => {
    const { session_id } = c.req.valid('param');
    const { number } = c.req.valid('json');
    const session = await httpErrors([...MISSING_OR_REFUSED, [UNAVAILABLE, 503]], () => actions.acknowledgeStop(session_id, number));
    return c.json(answerOf(session), 200);
  });

  routes.openapi(stream, async (c) => {
    const { session_id } = c.req.valid('param');
    await checkExists(session_id);
    return streamEvents(c, parts, session_id, lastEventId(c));
  });

  routes.openapi(reply, async (c) => {
    const { session_id } = c.req.valid('param');
    const session = await withForm(c.req.raw, { filesIn: 'files', maxFileBytes: MAX_REPLY_UPLOAD_BYTES }, async (form) => {
      const { question, text } = readInput(ReplyFields, form.fields, 'body');
      await checkExists(session_id);
      if (form.isTooLarge) throw new HTTPException(413, { message: 'Reply attachments exceed 25 MiB' });
      const files = await Promise.all(form.files.map(read));
      return httpErrors(
        [
          [InvalidValueError, 409],
          [UNAVAILABLE, 503],
        ],
        () => actions.reply(session_id, question, text, files),
      );
    });
    return c.json(answerOf(session), 200);
  });

  return routes;
}
