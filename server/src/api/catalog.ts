import { createRoute, type OpenAPIHono, z } from '@hono/zod-openapi';
import type { LimitRepositoryPort, NodeRepositoryPort } from '../core/repositories.ts';
import { NotFoundError } from '../core/errors.ts';
import { mayTry } from '../core/signIns.ts';
import type { SignIn } from '../core/starts.ts';
import { LimitAnswer, NodeAnswer } from './answers.ts';
import { newRoutes } from './app.ts';
import { answer, INVALID_INPUT, named, operation } from './describe.ts';
import { httpErrors } from './errors.ts';

export interface CatalogParts {
  readonly nodes: Pick<NodeRepositoryPort, 'listNodes'>;
  readonly limits: Pick<LimitRepositoryPort, 'listLimits'>;
  readonly signIns: { listSignIns(): readonly SignIn[]; tryAgain(provider: string): SignIn };
}

const ProviderSignIn = named(
  'ProviderSignIn',
  z.strictObject({ provider: z.string(), works: z.boolean().nullable(), may_try: z.boolean() }),
);

const shown = (known: SignIn): z.output<typeof ProviderSignIn> => ({
  provider: known.provider,
  works: known.works,
  may_try: mayTry(known),
});

const listNodes = createRoute({
  ...operation({ name: 'list_nodes', method: 'get', path: '/api/nodes' }),
  responses: { 200: answer(z.array(NodeAnswer)) },
});

const listLimits = createRoute({
  ...operation({ name: 'list_limits', method: 'get', path: '/api/limits' }),
  responses: { 200: answer(z.array(LimitAnswer)) },
});

const listSignIns = createRoute({
  ...operation({ name: 'list_sign_ins', method: 'get', path: '/api/sign-ins' }),
  responses: { 200: answer(z.array(ProviderSignIn)) },
});

const tryAgain = createRoute({
  ...operation({ name: 'try_again', method: 'post', path: '/api/sign-ins/{provider}/try-again' }),
  request: { params: z.object({ provider: z.string() }) },
  responses: { 200: answer(ProviderSignIn), ...INVALID_INPUT },
});

export function catalogRoutes({ nodes, limits, signIns }: CatalogParts): OpenAPIHono {
  const routes = newRoutes();
  routes.openapi(listNodes, (c) => c.json(nodes.listNodes(), 200));
  routes.openapi(listLimits, (c) => c.json(limits.listLimits(), 200));
  routes.openapi(listSignIns, (c) => c.json(signIns.listSignIns().map(shown), 200));
  routes.openapi(tryAgain, async (c) => {
    const { provider } = c.req.valid('param');
    return c.json(shown(await httpErrors([[NotFoundError, 404]], () => signIns.tryAgain(provider))), 200);
  });
  return routes;
}
