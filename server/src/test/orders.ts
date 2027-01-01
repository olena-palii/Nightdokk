import { setImmediate } from 'node:timers/promises';

const MOST_STEPS = 200;

export type Outcome = 'works' | 'refused' | 'lost' | 'gone';
const FAULTS: readonly Outcome[] = ['refused', 'lost', 'gone'];

interface Parked {
  readonly label: string;
  readonly canFail: boolean;
  readonly go: (outcome: Outcome) => void;
  readonly arrives: () => void;
}

interface Option {
  readonly label: string;
  readonly act: () => void;
}

class Choices {
  readonly #path: { taken: number; of: number }[] = [];
  #depth = 0;

  next(of: number): number {
    const known = this.#path[this.#depth];
    this.#depth += 1;
    if (known !== undefined) return known.taken;
    this.#path.push({ taken: 0, of });
    return 0;
  }

  advance(): boolean {
    this.#depth = 0;
    for (let last = this.#path.at(-1); last !== undefined; last = this.#path.at(-1)) {
      last.taken += 1;
      if (last.taken < last.of) return true;
      this.#path.pop();
    }
    return false;
  }
}

export interface Budget {
  readonly faults?: number;
  readonly restarts?: number;
}

interface Watch {
  readonly check: () => void;
  readonly restart: () => void;
}

export class Play {
  readonly trace: string[] = [];
  readonly #choices: Choices;
  #parked: Parked[] = [];
  #faults: number;
  #restarts: number;
  #unfinished = 0;
  #isFree = false;

  constructor(choices: Choices, { faults = 0, restarts = 0 }: Budget) {
    this.#choices = choices;
    this.#faults = faults;
    this.#restarts = restarts;
  }

  pause(label: string, arrives?: () => void): Promise<Outcome> {
    if (this.#isFree) return Promise.resolve('works');
    return new Promise((go) => {
      this.#parked.push({ label, canFail: arrives !== undefined, go, arrives: arrives ?? (() => undefined) });
    });
  }

  async run(actions: Readonly<Record<string, () => Promise<unknown>>>, watch: Watch): Promise<void> {
    const errors: unknown[] = [];
    for (const [name, action] of Object.entries(actions)) {
      this.#unfinished += 1;
      void this.pause(`${name} begins`)
        .then(action)
        .catch((error: unknown) => errors.push(error))
        .finally(() => (this.#unfinished -= 1));
    }
    while (this.#unfinished > 0) {
      await this.#step(watch);
      if (errors.length > 0) throw new AggregateError(errors, 'An action broke');
    }
    this.#isFree = true;
  }

  async #step(watch: Watch): Promise<void> {
    await setImmediate();
    watch.check();
    if (this.#unfinished === 0) return;
    if (this.#parked.length === 0) throw new Error('Everybody waits for ever');
    if (this.trace.length > MOST_STEPS) throw new Error('Still busy');
    const options = this.#options(watch);
    const option = options[this.#choices.next(options.length)];
    if (option === undefined) throw new Error('The same choices led to another order');
    this.trace.push(option.label);
    option.act();
  }

  #options({ restart }: Watch): Option[] {
    const options = this.#parked.flatMap((call) => this.#outcomesOf(call));
    if (this.#restarts === 0) return options;
    const calls = this.#parked.filter(({ canFail }) => canFail);
    options.push({ label: 'Nightdokk restarts', act: () => this.#restart(restart, []) });
    if (calls.length > 0) options.push({ label: 'Nightdokk restarts, its calls arrive', act: () => this.#restart(restart, calls) });
    return options;
  }

  #outcomesOf(call: Parked): Option[] {
    const finish = (outcome: Outcome): Option => ({
      label: outcome === 'works' ? call.label : `${call.label}: ${outcome}`,
      act: () => {
        this.#parked = this.#parked.filter((each) => each !== call);
        if (outcome !== 'works') this.#faults -= 1;
        call.go(outcome);
      },
    });
    const faults = call.canFail && this.#faults > 0 ? FAULTS : [];
    return [finish('works'), ...faults.map(finish)];
  }

  #restart(restart: () => void, calls: readonly Parked[]): void {
    for (const call of calls) call.arrives();
    this.#restarts -= 1;
    this.#parked = [];
    this.#unfinished = 0;
    restart();
  }
}

export async function everyOrder(budget: Budget, tell: (play: Play) => Promise<void>): Promise<number> {
  const choices = new Choices();
  let orders = 0;
  do {
    const play = new Play(choices, budget);
    try {
      await tell(play);
    } catch (error) {
      throw new Error(`After: ${play.trace.join(' | ')}`, { cause: error });
    }
    orders += 1;
  } while (choices.advance());
  return orders;
}
