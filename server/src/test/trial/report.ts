const second = (milliseconds: number): string => `${(milliseconds / 1000).toFixed(milliseconds < 10_000 ? 2 : 0)} s`;

export class Report {
  readonly #began = performance.now();
  readonly #problems: string[] = [];
  readonly #waits = new Map<string, number[]>();

  say(text: string): void {
    console.log(`[${second(performance.now() - this.#began).padStart(6)}] ${text}`);
  }

  noAnswer(kind: string, error: unknown): string {
    const cause = error instanceof Error && error.cause instanceof Error ? `, because of ${String(error.cause)}` : '';
    const text = `${kind}, after ${second(performance.now() - this.#began)}: ${String(error)}${cause}`;
    this.say(`No good answer: ${text}`);
    return text;
  }

  others(before: readonly string[], after: readonly string[]): void {
    const now = new Set(after);
    const missing = before.filter((id) => !now.has(id));
    if (missing.length === 0) this.say(`All ${String(before.length)} containers of others are still there`);
    else this.say(`LOOK     ${String(missing.length)} containers of others are gone. Did they end by themselves? ${missing.join(', ')}`);
  }

  check(isRight: boolean, right: string, wrong: string): void {
    this.say(isRight ? `OK       ${right}` : `PROBLEM  ${wrong}`);
    if (!isRight) this.#problems.push(wrong);
  }

  async timed<T>(kind: string, work: () => Promise<T>): Promise<T> {
    const from = performance.now();
    try {
      return await work();
    } finally {
      const waits = this.#waits.get(kind) ?? [];
      waits.push(performance.now() - from);
      this.#waits.set(kind, waits);
    }
  }

  end(): boolean {
    console.log('\nHow long each request took (half of them, 95 of 100, 99 of 100, the slowest):');
    for (const [kind, all] of this.#waits) {
      const sorted = all.toSorted((one, other) => one - other);
      const at = (share: number): string => second(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? 0);
      console.log(`  ${kind.padEnd(34)} ${String(all.length).padStart(5)} times  ${at(0.5)}, ${at(0.95)}, ${at(0.99)}, ${at(1)}`);
    }
    console.log(
      this.#problems.length === 0 ? '\nThe trial found no problem.' : `\nThe trial found ${String(this.#problems.length)} problem(s):`,
    );
    for (const problem of this.#problems) console.log(`  - ${problem}`);
    return this.#problems.length === 0;
  }
}
