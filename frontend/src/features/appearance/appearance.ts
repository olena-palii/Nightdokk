import { startDesign } from './design';

export const APPEARANCES = ['system', 'light', 'dark'] as const;
export type Appearance = (typeof APPEARANCES)[number];

const STORAGE_KEY = 'nightdokk:appearance';
const DARK = '(prefers-color-scheme: dark)';

export function readAppearance(): Appearance {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return APPEARANCES.find((appearance) => appearance === stored) ?? 'system';
  } catch {
    return 'system';
  }
}

function paint(appearance: Appearance): void {
  const system = window.matchMedia(DARK).matches ? 'dark' : 'light';
  document.documentElement.dataset['theme'] = appearance === 'system' ? system : appearance;
}

const listeners = new Set<() => void>();

export function onAppearance(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function chooseAppearance(appearance: Appearance): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, appearance);
  } finally {
    paint(appearance);
    for (const listener of listeners) listener();
  }
}

export function startAppearance(): void {
  startDesign();
  paint(readAppearance());
  window.matchMedia(DARK).addEventListener('change', () => paint(readAppearance()));
}
