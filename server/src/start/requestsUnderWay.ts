import type { OpenAPIHono } from '@hono/zod-openapi';
import type { Log } from '../core/log.ts';

type Site = Pick<OpenAPIHono, 'fetch'>;

export class RequestsUnderWay implements Site {
  readonly #site: Site;
  readonly #log: Log | null;
  readonly #underWay = new Set<Promise<Response>>();

  constructor(site: Site, log: Log | null) {
    this.#site = site;
    this.#log = log;
  }

  readonly fetch = async (request: Request, env?: object): Promise<Response> => {
    const response = await this.withoutLog.fetch(request, env);
    const { pathname, search } = new URL(request.url);
    this.#log?.info(`${request.method} ${pathname}${search} ${String(response.status)}`);
    return response;
  };

  readonly withoutLog = { fetch: (request: Request, env?: object): Promise<Response> => this.#answer(request, env) };

  async #answer(request: Request, env?: object): Promise<Response> {
    const answering = Promise.resolve(this.#site.fetch(request, env));
    this.#underWay.add(answering);
    try {
      return await answering;
    } finally {
      this.#underWay.delete(answering);
    }
  }

  async allAnswered(): Promise<void> {
    while (this.#underWay.size > 0) await Promise.allSettled(this.#underWay);
  }
}
