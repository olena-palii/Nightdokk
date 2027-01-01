import { newId } from '@/domain/newId';

const PLACE = 'nightdokk:start-key';

interface Held {
  key: string;
  task: string;
}

let unstored: Held | null = null;

function held(): Held | null {
  try {
    const stored = JSON.parse(window.localStorage.getItem(PLACE) ?? 'null') as Held | null;
    return stored ?? unstored;
  } catch {
    return unstored;
  }
}

function keep(next: Held | null) {
  unstored = next;
  try {
    if (next === null) window.localStorage.removeItem(PLACE);
    else window.localStorage.setItem(PLACE, JSON.stringify(next));
  } catch (error) {
    console.warn('The key of a run being started is kept only until a reload', error);
  }
}

export function startKey(task: string): string {
  const before = held();
  if (before?.task === task) return before.key;
  const key = newId();
  keep({ key, task });
  return key;
}

export function dropStartKey(key: string) {
  if (held()?.key === key) keep(null);
}
