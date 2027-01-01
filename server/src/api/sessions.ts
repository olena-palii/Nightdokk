import { readFile } from 'node:fs/promises';
import { createRoute, type OpenAPIHono, z } from '@hono/zod-openapi';
import { HTTPException } from 'hono/http-exception';
import type { ReplyFile, SessionActions } from '../app/sessions.ts';
import { InvalidValueError, NotFoundError } from '../core/errors.ts';
import { Id } from '../core/ids.ts';
import { newRoutes } from './app.ts';
import { answer, INVALID_INPUT, jsonBody, named, numberFromText, operation, reference } from './describe.ts';
import { httpErrors, readInput, UNAVAILABLE } from './errors.ts';
import { type UploadedFile, withForm } from './forms.ts';
import { lastEventId, type LiveEventParts, streamEvents } from './liveEvents.ts';
import { answerOf, SessionAnswer } from './sessionSchemas.ts';
import { DomainEvent } from '../core/events.ts';

const MAX_REPLY_UPLOAD_BYTES = 25 * 1024 * 1024;

export interface SessionParts extends LiveEventParts {
  readonly actions: Pick<SessionActions, 'reply' | 'acknowledgeStop'>;
}

const ofSession = z.object({ session_id: Id });

const AcknowledgeStop = named('AcknowledgeStop', z.strictObject({ number: z.int().min(1) }));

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

  routes.openapi(acknowledgeStop, async (c) => {
    const { session_id } = c.req.valid('param');
    const { number } = c.req.valid('json');
    const session = await httpErrors(
      [
        [NotFoundError, 404],
        [InvalidValueError, 409],
        [UNAVAILABLE, 503],
      ],
      () => actions.acknowledgeStop(session_id, number),
    );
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
