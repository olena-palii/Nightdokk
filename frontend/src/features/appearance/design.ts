export const DESIGNS = [
  { value: 'harbor', label: 'Harbor' },
  { value: 'shift-log', label: 'Shift log' },
  { value: 'signal', label: 'Signal' },
] as const;
export type Design = (typeof DESIGNS)[number]['value'];

const OWN_KEY = 'nightdokk:design';
const DEFAULT_KEY = 'nightdokk:design-default';

let own: Design | undefined;

const findDesign = (name: string | null | undefined): Design | undefined => DESIGNS.find(({ value }) => value === name)?.value;

export const designOrFirst = (name: string | null | undefined): Design => findDesign(name) ?? DESIGNS[0].value;

export const designLabel = (design: Design): string => DESIGNS.find(({ value }) => value === design)?.label ?? design;

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function keep(key: string, name: string | null): void {
  try {
    if (name === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, name);
  } catch {
    return;
  }
}

const listeners = new Set<() => void>();

export function onDesign(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function show(design: Design): void {
  document.documentElement.dataset['design'] = design;
  for (const listener of listeners) listener();
}

export function shownDesign(): Design {
  return designOrFirst(document.documentElement.dataset['design']);
}

export function chooseDesign(design: Design): void {
  own = design;
  keep(OWN_KEY, design);
  show(design);
}

export const keptDefaultDesign = (): string | null => read(DEFAULT_KEY);

export function applyDefaultDesign(name: string | null): void {
  keep(DEFAULT_KEY, name);
  if (own === undefined) show(designOrFirst(name));
}

export function followDefaultDesign(design: Design): void {
  if (own !== design) return;
  own = undefined;
  keep(OWN_KEY, null);
}

export function startDesign(): void {
  own = findDesign(read(OWN_KEY));
  show(own ?? designOrFirst(keptDefaultDesign()));
}
