import { expect, it } from 'vitest';
import { assigned, columns, inserted, sql } from './sql.ts';

const partsOf = ({ text, values }: ReturnType<typeof sql>) => ({ text, values });

it('a value never becomes a part of the query', () => {
  const query = sql`SELECT id FROM sessions WHERE title = ${"'; DROP TABLE sessions"} AND pinned = ${true}`;
  expect(partsOf(query)).toEqual({ text: 'SELECT id FROM sessions WHERE title = ? AND pinned = ?', values: ["'; DROP TABLE sessions", 1] });
});

it('a part keeps its values in their places', () => {
  const part = sql`state = ${'running'}`;
  const query = sql`SELECT ${columns(['id', 'runs.name'])} FROM runs WHERE id > ${1} AND ${part} LIMIT ${2}`;
  expect(partsOf(query)).toEqual({ text: 'SELECT id, runs.name FROM runs WHERE id > ? AND state = ? LIMIT ?', values: [1, 'running', 2] });
});

it('writes the names and values of a row', () => {
  const row = { id: 'a', pinned: false, error: null };
  expect(partsOf(inserted(row))).toEqual({ text: '(id, pinned, error) VALUES (?, ?, ?)', values: ['a', 0, null] });
  expect(partsOf(assigned(row))).toEqual({ text: 'id = ?, pinned = ?, error = ?', values: ['a', 0, null] });
});

it.each(['id; DROP TABLE runs', 'a b', 'a.b.c', ''])('refuses %j as the name of a column', (name) => {
  expect(() => columns([name])).toThrow('Not the name of a column');
  expect(() => inserted({ [name]: 1 })).toThrow('Not the name of a column');
  expect(() => assigned({ [name]: 1 })).toThrow('Not the name of a column');
});

it('refuses a row without columns', () => {
  expect(() => inserted({})).toThrow('none given');
});

it('refuses a query that does not name its columns', () => {
  const message = 'Name the columns instead of *';
  expect(() => sql`SELECT * FROM runs`).toThrow(message);
  expect(() => sql`SELECT runs.* FROM runs`).toThrow(message);
  expect(() => sql`SELECT DISTINCT * FROM runs`).toThrow(message);
  expect(() => sql`SELECT id, * FROM runs`).toThrow(message);
  expect(() => sql`INSERT INTO runs (id) VALUES (${1}) RETURNING *`).toThrow(message);
  expect(sql`SELECT COUNT(*), 2 * 3 FROM runs`.values).toEqual([]);
});
