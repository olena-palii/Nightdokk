import { setImmediate } from 'node:timers/promises';

const MOST_STEPS = 200;

export type Outcome = 'works' | 'refused' | 'lost' | 'late' | 'gone' | 'cut off' | 'done but refused';
const FAULTS: readonly Outcome[] = ['refused', 'lost', 'late', 'gone'];

interface Parked {
  readonly label: string;
  readonly kind: 'start' | 'call' | 'late call';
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
  readonly outcomes?: readonly Outcome[];
}

type Actions = Readonly<Record<string, () => Promise<unknown>>>;

interface Watch {
  readonly check: () => void;
  readonly restart: () => Actions;
}

export class Play {
  readonly trace: string[] = [];
  readonly #choices: Choices;
  #parked: Parked[] = [];
  readonly #outcomes: readonly Outcome[];
  #faults: number;
  #restarts: number;
  #unfinished = 0;
  #isFree = false;
  readonly #errors: unknown[] = [];

  constructor(choices: Choices, { faults = 0, restarts = 0, outcomes = FAULTS }: Budget) {
    this.#choices = choices;
    this.#outcomes = outcomes;
    this.#faults = faults;
    this.#restarts = restarts;
  }

  pause(label: string, arrives: () => void): Promise<Outcome> {
    if (this.#isFree) return Promise.resolve('works');
    return this.#park({ label, kind: 'call', arrives });
  }

  async run(actions: Actions, watch: Watch): Promise<void> {
    this.#begin(actions);
    while (this.#unfinished > 0 || this.#parked.length > 0) {
      await this.#step(watch);
      if (this.#errors.length > 0) throw new AggregateError(this.#errors, 'An action broke');
    }
    this.#isFree = true;
  }

  #park(call: Omit<Parked, 'go'>): Promise<Outcome> {
    return new Promise((go) => void this.#parked.push({ ...call, go }));
  }

  #begin(actions: Actions): void {
    for (const [name, action] of Object.entries(actions)) {
      this.#unfinished += 1;
      void this.#park({ label: `${name} begins`, kind: 'start', arrives: () => undefined })
        .then(action)
        .catch((error: unknown) => this.#errors.push(error))
        .finally(() => (this.#unfinished -= 1));
    }
  }

  async #step(watch: Watch): Promise<void> {
    await setImmediate();
    watch.check();
    if (this.#unfinished === 0 && this.#parked.length === 0) return;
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
    const calls = this.#parked.filter(({ kind }) => kind === 'call');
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
        if (outcome === 'late') this.#parked.push({ ...call, label: `${call.label} works late`, kind: 'late call' });
        if (call.kind === 'late call') call.arrives();
        else call.go(outcome);
      },
    });
    const faults = call.kind === 'call' && this.#faults > 0 ? this.#outcomes : [];
    return [finish('works'), ...faults.map(finish)];
  }

  #restart(restart: () => Actions, calls: readonly Parked[]): void {
    for (const call of calls) call.arrives();
    this.#restarts -= 1;
    this.#parked = this.#parked.filter(({ kind }) => kind !== 'call');
    this.#unfinished = this.#parked.filter(({ kind }) => kind === 'start').length;
    this.#begin(restart());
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
