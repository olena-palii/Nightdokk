import { createRoute, type OpenAPIHono, z } from '@hono/zod-openapi';
import type { SessionActions } from '../app/sessions.ts';
import { ExecutorFailedError, NodeUnavailableError, NoSuchArtifactError, NotFoundError } from '../core/errors.ts';
import { Id } from '../core/ids.ts';
import type { Log } from '../core/log.ts';
import type { ArtifactRepositoryPort, SessionRepositoryPort } from '../core/repositories.ts';
import { SessionState } from '../core/stateMachine.ts';
import { ArtifactAnswer, SessionUsage } from './answers.ts';
import { newRoutes } from './app.ts';
import { answer, INVALID_INPUT, named, operation, orNull } from './describe.ts';
import { download } from './download.ts';
import { httpErrors } from './errors.ts';
import { answerOf, SessionAnswer } from './sessionSchemas.ts';

export interface SessionReadingParts {
  readonly sessions: Pick<SessionRepositoryPort, 'getSession' | 'listSessions'>;
  readonly artifacts: Pick<ArtifactRepositoryPort, 'listArtifacts'>;
  readonly usage: { sessionUsage(sessionId: string): SessionUsage };
  readonly files: Pick<SessionActions, 'previewArchive' | 'files' | 'openArtifact'>;
  readonly log: Log;
}

const ofSession = z.object({ session_id: Id });

const ArchivePreview = named('ArchivePreview', z.strictObject({ stops_agent: z.boolean(), uncommitted_changes: z.boolean().nullable() }));
const SessionFiles = named('SessionFiles', z.strictObject({ path: z.string().nullable() }));

const listSessions = createRoute({
  ...operation({ name: 'list_sessions', method: 'get', path: '/api/sessions' }),
  request: {
    query: z.object({
      project_id: orNull(Id).optional(),
      state: orNull(SessionState).optional(),
      tag: orNull(z.string()).optional(),
    }),
  },
  responses: { 200: answer(z.array(SessionAnswer)), ...INVALID_INPUT },
});

const getSession = createRoute({
  ...operation({ name: 'get_session', method: 'get', path: '/api/sessions/{session_id}' }),
  request: { params: ofSession },
  responses: { 200: answer(SessionAnswer), ...INVALID_INPUT },
});

const getUsage = createRoute({
  ...operation({ name: 'get_usage', method: 'get', path: '/api/sessions/{session_id}/usage' }),
  request: { params: ofSession },
  responses: { 200: answer(SessionUsage), ...INVALID_INPUT },
});

const files = createRoute({
  ...operation({ name: 'files', method: 'get', path: '/api/sessions/{session_id}/files' }),
  request: { params: ofSession },
  responses: { 200: answer(SessionFiles), ...INVALID_INPUT },
});

const previewArchive = createRoute({
  ...operation({ name: 'preview_archive', method: 'get', path: '/api/sessions/{session_id}/archive' }),
  request: { params: ofSession },
  responses: { 200: answer(ArchivePreview), ...INVALID_INPUT },
});

const listArtifacts = createRoute({
  ...operation({ name: 'list_artifacts', method: 'get', path: '/api/sessions/{session_id}/artifacts' }),
  request: { params: ofSession },
  responses: { 200: answer(z.array(ArtifactAnswer)), ...INVALID_INPUT },
});

const ANY_TYPE: Record<string, { schema: object }> = { 'application/json': { schema: {} } };

const artifactContent = createRoute({
  ...operation({ name: 'artifact_content', method: 'get', path: '/api/sessions/{session_id}/artifacts/{artifact_id}/content' }),
  request: { params: z.object({ session_id: Id, artifact_id: Id }) },
  responses: { 200: { description: 'Successful Response', content: ANY_TYPE }, ...INVALID_INPUT },
});

const found = <T>(work: () => T | Promise<T>): Promise<T> => httpErrors([[NotFoundError, 404]], work);

const foundOnNode = <T>(work: () => Promise<T>): Promise<T> => httpErrors([[NodeUnavailableError, 503]], () => found(work));

export function sessionReadingRoutes(parts: SessionReadingParts): OpenAPIHono {
  const { sessions, artifacts, usage, files: folder, log } = parts;
  const routes = newRoutes();

  routes.openapi(listSessions, (c) => {
    const { project_id, state, tag } = c.req.valid('query');
    const wanted = { ...(project_id && { projectId: project_id }), ...(state && { state }), ...(typeof tag === 'string' && { tag }) };
    return c.json(sessions.listSessions(wanted).map(answerOf), 200);
  });

  routes.openapi(getSession, async (c) => {
    const { session_id } = c.req.valid('param');
    return c.json(answerOf(await found(() => sessions.getSession(session_id))), 200);
  });

  routes.openapi(getUsage, async (c) => {
    const { session_id } = c.req.valid('param');
    return c.json(await found(() => usage.sessionUsage(session_id)), 200);
  });

  routes.openapi(files, async (c) => {
    const { session_id } = c.req.valid('param');
    return c.json(await foundOnNode(() => folder.files(session_id)), 200);
  });

  routes.openapi(previewArchive, async (c) => {
    const { session_id } = c.req.valid('param');
    return c.json(await foundOnNode(() => folder.previewArchive(session_id)), 200);
  });

  routes.openapi(listArtifacts, async (c) => {
    const { session_id } = c.req.valid('param');
    const { id } = await found(() => sessions.getSession(session_id));
    return c.json(artifacts.listArtifacts(id), 200);
  });

  routes.openapi(artifactContent, async (c) => {
    const { session_id, artifact_id } = c.req.valid('param');
    return foundOnNode(async () => {
      try {
        const { artifact, content } = await folder.openArtifact(session_id, artifact_id);
        return await download(c, artifact.mime_type, content, log);
      } catch (error) {
        if (!(error instanceof NoSuchArtifactError || error instanceof ExecutorFailedError)) throw error;
        throw new NotFoundError('Artifact content unavailable', { cause: error });
      }
    });
  });

  return routes;
}
