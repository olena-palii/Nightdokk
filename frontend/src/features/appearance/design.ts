export const DESIGNS = [
  { value: 'shift-log', label: 'Shift log' },
  { value: 'signal', label: 'Signal' },
  { value: 'harbor', label: 'Harbor' },
] as const;
export type Design = (typeof DESIGNS)[number]['value'];

const STORAGE_KEY = 'nightdokk:design';

function knownDesign(name: string | null | undefined): Design {
  return DESIGNS.find(({ value }) => value === name)?.value ?? DESIGNS[0].value;
}

function savedDesign(): Design {
  try {
    return knownDesign(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return DESIGNS[0].value;
  }
}

function paint(design: Design): void {
  document.documentElement.dataset['design'] = design;
}

const listeners = new Set<() => void>();

export function onDesign(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function shownDesign(): Design {
  return knownDesign(document.documentElement.dataset['design']);
}

export function chooseDesign(design: Design): void {
  paint(design);
  for (const listener of listeners) listener();
  try {
    window.localStorage.setItem(STORAGE_KEY, design);
  } catch {
    return;
  }
}

export function startDesign(): void {
  paint(savedDesign());
}
