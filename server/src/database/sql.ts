type Value = string | number | bigint | boolean | null | Uint8Array;
type Bound = Exclude<Value, boolean>;
type Fields = Readonly<Record<string, Value>>;

const COLUMN_NAME = /^([a-z_]+\.)?[a-z][a-z0-9_]*$/;
const EVERY_COLUMN = /(\bSELECT|\bDISTINCT|\bRETURNING|,|\.)\s*\*/i;

class Sql {
  readonly #text: string;
  readonly #values: readonly Bound[];

  constructor(text: string, values: readonly Bound[]) {
    this.#text = text;
    this.#values = values;
  }

  get text(): string {
    return this.#text;
  }

  get values(): readonly Bound[] {
    return this.#values;
  }
}
export type { Sql };

const bound = (value: Value): Bound => (typeof value === 'boolean' ? Number(value) : value);

export function sql(parts: TemplateStringsArray, ...given: readonly (Sql | Value)[]): Sql {
  const pieces = given.map((each) => (each instanceof Sql ? each : new Sql('?', [bound(each)])));
  const text = parts.map((part, index) => part + (pieces[index]?.text ?? '')).join('');
  if (EVERY_COLUMN.test(text)) throw new Error(`Name the columns instead of *, because a later version may add one: ${text}`);
  return new Sql(
    text,
    pieces.flatMap(({ values }) => values),
  );
}

function checkedNames(names: readonly string[]): readonly string[] {
  const wrong = names.find((name) => !COLUMN_NAME.test(name));
  if (names.length === 0 || wrong !== undefined) throw new Error(`Not the name of a column: ${wrong ?? 'none given'}`);
  return names;
}

export const columns = (names: readonly string[]): Sql => new Sql(checkedNames(names).join(', '), []);

export function inserted(fields: Fields): Sql {
  const names = checkedNames(Object.keys(fields));
  return new Sql(`(${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`, Object.values(fields).map(bound));
}

export function assigned(fields: Fields): Sql {
  const names = checkedNames(Object.keys(fields));
  return new Sql(names.map((name) => `${name} = ?`).join(', '), Object.values(fields).map(bound));
}

export const oneOf = (values: readonly string[]): Sql => sql`(SELECT value FROM json_each(${JSON.stringify(values)}))`;
