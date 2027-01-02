export const BEGIN = '2026-12-11T00:00:00Z';

const CHANGING =
  /(?<id>[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})|(?<time>\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d))|(?<commit>(?<![0-9a-zA-Z])[0-9a-f]{40}(?![0-9a-zA-Z]))|(?<short>(?<=newest-base-)[0-9a-f]{12}(?=\.bundle))/g;

type Kind = 'id' | 'commit';

const byName = ([a]: [string, unknown], [b]: [string, unknown]): number => (a < b ? -1 : 1);

function timeSinceTheBegin(text: string): string {
  const passed = Date.parse(text) - Date.parse(BEGIN);
  return `<time ${passed < 0 ? '-' : '+'}${String(Math.abs(passed) / 1000)}s>`;
}

export class NormalForm {
  readonly #folder: string;
  readonly #names = { id: new Map<string, string>(), commit: new Map<string, string>() };

  constructor(folder: string) {
    this.#folder = folder;
  }

  of(value: unknown): unknown {
    if (typeof value === 'string') return this.#text(value);
    if (Array.isArray(value)) return value.map((each) => this.of(each));
    if (typeof value !== 'object' || value === null) return value;
    const fields = Object.entries(value).filter(([, each]) => each !== undefined);
    return Object.fromEntries(fields.sort(byName).map(([key, each]) => [this.#text(key), this.#field(key, each)]));
  }

  #field(key: string, value: unknown): unknown {
    return this.of(key.endsWith('_json') && typeof value === 'string' ? JSON.parse(value) : value);
  }

  #text(text: string): string {
    return text.replaceAll(this.#folder, '<folder>').replaceAll(CHANGING, (found, id?: string, time?: string, commit?: string) => {
      if (id !== undefined) return this.#name('id', found);
      if (time !== undefined) return timeSinceTheBegin(found);
      return commit === undefined ? this.#nameOfShort(found) : this.#name('commit', found);
    });
  }

  #nameOfShort(start: string): string {
    for (const [commit, name] of this.#names.commit) if (commit.startsWith(start)) return name;
    throw new Error(`No commit begins with ${start}`);
  }

  #name(kind: Kind, key: string): string {
    const known = this.#names[kind];
    const name = known.get(key) ?? `<${kind} ${String(known.size + 1)}>`;
    known.set(key, name);
    return name;
  }
}

function eventOf(block: string): unknown {
  const fields = Object.fromEntries(
    block.split('\n').map((line) => [line.slice(0, line.indexOf(': ')), line.slice(line.indexOf(': ') + 2)]),
  );
  return { ...fields, data: JSON.parse(fields.data ?? 'null') as unknown };
}

export const eventsOf = (stream: string): unknown[] =>
  stream
    .split('\n\n')
    .filter((block) => block !== '')
    .map(eventOf);

function valueAt(answers: ReadonlyMap<string, unknown>, place: string): string {
  const [name = '', ...parts] = place.split('.');
  const value = parts.reduce<unknown>(
    (found, part) => (typeof found === 'object' && found !== null ? (found as Record<string, unknown>)[part] : undefined),
    answers.get(name),
  );
  if (typeof value !== 'string' && typeof value !== 'number') throw new Error(`{${place}} is neither a text nor a number`);
  return String(value);
}

export function filled(value: unknown, answers: ReadonlyMap<string, unknown>): unknown {
  if (typeof value === 'string') return value.replaceAll(/\{([\w.]+)\}/g, (_, place: string) => valueAt(answers, place));
  if (Array.isArray(value)) return value.map((each) => filled(each, answers));
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([key, each]) => [key, filled(each, answers)]));
}
