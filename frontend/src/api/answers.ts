type Listener = (isSilent: boolean) => void;

const listeners = new Set<Listener>();
let seen = 0;

export const answersSeen = () => seen;

export function onConnection(listener: Listener): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function announceSilence() {
  for (const listener of listeners) listener(true);
}

export function announceAnswer() {
  seen += 1;
  for (const listener of listeners) listener(false);
}
