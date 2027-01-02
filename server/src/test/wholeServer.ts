import { onTestFinished } from 'vitest';
import type { Session } from '../core/session.ts';
import { temporaryFolder } from './storedSession.ts';
import { startNewServer } from './stories/newServer.ts';
import { type PretendParts, pretendPartsIn } from './stories/playStory.ts';
import { ROUND_SECONDS } from './stories/story.ts';

export interface Answer<Body = unknown> {
  readonly status: number;
  readonly body: Body;
}

type StartedServer = Awaited<ReturnType<typeof startNewServer>>;

export class WholeServer {
  readonly parts: PretendParts;
  readonly server: StartedServer;
  readonly #underWay: ReadonlySet<Promise<unknown>>;
  #containers = 0;

  private constructor(parts: PretendParts, server: StartedServer, underWay: ReadonlySet<Promise<unknown>>) {
    this.parts = parts;
    this.server = server;
    this.#underWay = underWay;
  }

  static async start(changes: Partial<PretendParts> = {}, underWay: ReadonlySet<Promise<unknown>> = new Set()): Promise<WholeServer> {
    const parts = { ...pretendPartsIn(temporaryFolder()), ...changes };
    const server = await startNewServer(parts);
    onTestFinished(() => server.kill());
    const nightdokk = new WholeServer(parts, server, underWay);
    await nightdokk.becomeQuiet();
    return nightdokk;
  }

  ask<Body = unknown>(call: string, body: unknown = null): Promise<Answer<Body>> {
    const [method = '', address = ''] = call.split(' ');
    return this.answerOf(this.server.call(method, address, body));
  }

  async answerOf<Body>(asked: Response | Promise<Response>): Promise<Answer<Body>> {
    await this.becomeQuiet();
    const response = await asked;
    const isJson = response.headers.get('content-type')?.startsWith('application/json') === true;
    return { status: response.status, body: (isJson ? await response.json() : await response.text()) as Body };
  }

  async startSession(fields: object = {}): Promise<{ readonly id: string; readonly url: string; readonly wanted: object }> {
    const { body: projects } = await this.ask<{ id: string }[]>('GET /api/projects');
    const wanted = { project_id: projects[0]?.id, title: 'Session', provider: 'codex', agent: 'coder', prompt: 'Run tests', ...fields };
    const { status, body } = await this.ask<Session>('POST /api/sessions', wanted);
    if (status !== 201) throw new Error(`The session did not start: ${JSON.stringify(body)}`);
    this.#containers += 1;
    return { id: body.id, url: `/api/sessions/${body.id}`, wanted };
  }

  async says(...lines: readonly string[]): Promise<void> {
    const { containers } = this.parts.executor;
    containers.says(this.#container, lines);
    containers.exits(this.#container, 0);
    await this.becomeQuiet();
  }

  async saysAndWorksOn(...lines: readonly string[]): Promise<void> {
    this.parts.executor.containers.says(this.#container, lines);
    await this.becomeQuiet();
  }

  get #container(): string {
    return `container-${String(this.#containers)}`;
  }

  async becomeQuiet(): Promise<void> {
    await this.server.becomeQuiet();
    while (this.#underWay.size > 0) {
      await Promise.all(this.#underWay);
      await this.server.becomeQuiet();
    }
  }

  async pass(seconds: number): Promise<void> {
    for (let passed = 0; passed < seconds; passed += ROUND_SECONDS) {
      this.parts.clock.pass(ROUND_SECONDS);
      await this.becomeQuiet();
      this.server.startRound();
      await this.becomeQuiet();
    }
  }
}
