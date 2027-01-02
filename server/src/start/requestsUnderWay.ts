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
    const answering = Promise.resolve(this.#site.fetch(request, env));
    this.#underWay.add(answering);
    try {
      const response = await answering;
      const { pathname, search } = new URL(request.url);
      this.#log?.info(`${request.method} ${pathname}${search} ${String(response.status)}`);
      return response;
    } finally {
      this.#underWay.delete(answering);
    }
  };

  async allAnswered(): Promise<void> {
    while (this.#underWay.size > 0) await Promise.allSettled(this.#underWay);
  }
}
