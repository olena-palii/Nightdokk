import type { ConnectionPort, Providers } from '../../core/providers.ts';
import { eventsOf, filled, NormalForm } from './answers.ts';
import { PretendExecutor } from './pretendExecutor.ts';
import { PretendClock, pretendProviders, workingConnection } from './pretendParts.ts';
import { type Call, type PlayedStep, ROUND_SECONDS, type Step, type Story } from './story.ts';

export interface PretendParts {
  readonly folder: string;
  readonly home: string;
  readonly executor: PretendExecutor;
  readonly clock: PretendClock;
  readonly connection: ConnectionPort;
  readonly providers: Providers;
}

interface Answer {
  readonly status: number;
  readonly body: unknown;
}

export interface StoryServer {
  call(method: string, path: string, body: unknown): Promise<Response>;
  startRound(): void;
  becomeQuiet(): Promise<void>;
  kill(): Promise<void>;
}

export type StartServer = (parts: PretendParts) => Promise<StoryServer>;

async function answerOf(response: Response): Promise<Answer> {
  const [type] = (response.headers.get('content-type') ?? '').split(';');
  const text = await response.text();
  if (type === 'text/event-stream') return { status: response.status, body: eventsOf(text) };
  return { status: response.status, body: type === 'application/json' ? JSON.parse(text) : text };
}

const byStatus = (a: { status: number }, b: { status: number }): number => a.status - b.status;

class Player {
  readonly #parts: PretendParts;
  readonly #start: StartServer;
  readonly #normal: NormalForm;
  readonly #answers = new Map<string, unknown>();
  #server: StoryServer;
  #arrived: (Answer & { call: string })[] = [];
  #failures: unknown[] = [];
  #open = 0;

  constructor(parts: PretendParts, start: StartServer, server: StoryServer) {
    this.#parts = parts;
    this.#start = start;
    this.#server = server;
    this.#normal = new NormalForm(parts.folder);
  }

  async play(step: Step): Promise<PlayedStep> {
    this.#arrived = [];
    this.#parts.executor.requests.takeSent();
    await this.#act(step);
    await this.#server.becomeQuiet();
    if (this.#failures.length > 0) throw new AggregateError(this.#failures, 'A call got no answer');
    if ('at_once' in step) this.#arrived.sort(byStatus);
    const answers = this.#normal.of(this.#arrived);
    return { step, answers, requests: this.#normal.of(this.#parts.executor.requests.takeSent()) };
  }

  async #act(step: Step): Promise<void> {
    if ('call' in step) this.#call(step);
    else if ('at_once' in step) for (const call of step.at_once) this.#call(call);
    else if ('container' in step) this.#actInContainer(step);
    else if ('pass_seconds' in step) await this.#pass(step.pass_seconds);
    else if ('restart' in step) await this.#restart();
    else this.#changePodman(step);
  }

  #changePodman(
    step: Exclude<Step, Call | { at_once: unknown } | { container: number } | { pass_seconds: number } | { restart: true }>,
  ): void {
    const { requests } = this.#parts.executor;
    if ('hold' in step) requests.hold(step.hold);
    else if ('let_go' in step) requests.letGo(step.let_go);
    else if ('next' in step) requests.nextGets(step.next, step.gets);
    else requests.isGone = step.podman === 'gone';
  }

  #actInContainer(step: Extract<Step, { container: number }>): void {
    const { executor } = this.#parts;
    const id = `container-${String(step.container)}`;
    if (step.commits !== undefined) executor.commit(id);
    executor.containers.says(id, step.says ?? []);
    if (step.exits !== undefined) executor.containers.exits(id, step.exits);
  }

  async #pass(seconds: number): Promise<void> {
    for (let passed = 0; passed < seconds; passed += ROUND_SECONDS) {
      this.#parts.clock.pass(ROUND_SECONDS);
      await this.#server.becomeQuiet();
      this.#server.startRound();
      await this.#server.becomeQuiet();
    }
  }

  async #restart(): Promise<void> {
    if (this.#open > 0 || this.#parts.executor.requests.isHolding) throw new Error('A call or a held request still waits at the restart');
    await this.#server.kill();
    this.#server = await this.#start(this.#parts);
  }

  #call({ call, body, save_as }: Call): void {
    const written = String(filled(call, this.#answers));
    const space = written.indexOf(' ');
    this.#open += 1;
    const response = this.#server.call(written.slice(0, space), written.slice(space + 1), filled(body, this.#answers));
    response.then(answerOf).then(
      (answer) => {
        this.#open -= 1;
        this.#arrived.push({ call, ...answer });
        if (save_as !== undefined) this.#answers.set(save_as, answer.body);
      },
      (error: unknown) => this.#failures.push(error),
    );
  }

  async end(): Promise<void> {
    await this.#server.kill();
  }

  requireNothingLeft(): void {
    if (this.#open > 0 || !this.#parts.executor.requests.isSettled)
      throw new Error('A call, a held request or a trouble is left at the end');
  }
}

export async function playStory(story: Story, folder: string, start: StartServer): Promise<PlayedStep[]> {
  const home = `${folder}/home`;
  const executor = new PretendExecutor(home);
  const parts = { folder, home, executor, clock: new PretendClock(), connection: workingConnection, providers: pretendProviders() };
  const player = new Player(parts, start, await start(parts));
  try {
    const played: PlayedStep[] = [];
    for (const step of story.steps) played.push(await player.play(step));
    player.requireNothingLeft();
    return played;
  } finally {
    await player.end();
  }
}
