import type { KnowledgeNote, Run } from '@/domain/types';

export function settleMessages(run: Run, delivery: 'sent' | 'cancelled'): Run['stream'] {
  return run.stream.map((event) => (event.kind === 'message' && event.delivery === 'queued' ? { ...event, delivery } : event));
}

export const elapsedMinutes = (run: Run) => Math.floor(run.elapsedSec / 60);

export function uniqueNotePath(notes: readonly KnowledgeNote[], folder: string, name: string): string {
  const taken = new Set(notes.map((note) => note.path));
  let path = `${folder}/${name}.md`;
  for (let copy = 2; taken.has(path); copy += 1) path = `${folder}/${name}-${String(copy)}.md`;
  return path;
}
