import { newId } from '@/domain/newId';

const PREFIX = 'nightdokk:unsent:';
const KEEP_MS = 30 * 24 * 60 * 60 * 1000;

const listeners = new Set<() => void>();
const notStored = new Map<string, Stored>();

interface Stored {
  text: string;
  at: number;
  key?: string | undefined;
}

function parse(value: string | null): Stored | null {
  if (value === null) return null;
  try {
    const { text, at, key } = JSON.parse(value) as Partial<Stored>;
    return typeof text === 'string' && typeof at === 'number' ? { text, at, key } : null;
  } catch {
    return null;
  }
}

function stored(place: string): Stored | null {
  const unsaved = notStored.get(place);
  if (unsaved !== undefined) return unsaved;
  try {
    return parse(window.localStorage.getItem(PREFIX + place));
  } catch {
    return null;
  }
}

export function readUnsent(place: string): string {
  return stored(place)?.text ?? '';
}

function store(place: string, next: Stored): void {
  notStored.delete(place);
  try {
    if (next.text === '') window.localStorage.removeItem(PREFIX + place);
    else window.localStorage.setItem(PREFIX + place, JSON.stringify(next));
  } catch {
    notStored.set(place, next);
  }
  for (const listener of listeners) listener();
}

export function writeUnsent(place: string, text: string): void {
  store(place, { text, at: Date.now() });
}

export function keyOfUnsent(place: string): string {
  const held = stored(place);
  if (held?.key !== undefined) return held.key;
  const key = newId();
  store(place, { text: held?.text ?? '', at: Date.now(), key });
  return key;
}

export function dropUnsentKey(place: string, key: string): void {
  const held = stored(place);
  if (held?.key === key) writeUnsent(place, held.text);
}

export function forgetSent(place: string, sent: string): void {
  if (readUnsent(place) === sent) writeUnsent(place, '');
}

export function onUnsent(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

export function forgetOldUnsent(now = Date.now()): void {
  try {
    for (const key of Object.keys(window.localStorage)) {
      if (!key.startsWith(PREFIX)) continue;
      const stored = parse(window.localStorage.getItem(key));
      if (stored === null || now - stored.at > KEEP_MS) window.localStorage.removeItem(key);
    }
  } catch (error) {
    console.warn('Old unsent texts could not be removed', error);
  }
}
