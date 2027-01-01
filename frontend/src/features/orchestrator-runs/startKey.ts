import { newId } from '@/domain/newId';
import { readUnsent, writeUnsent } from '@/features/unsent-text/unsentText';
import { StartRefused } from '@/domain/startRefused';

const PLACE = 'new-run-key';

export const dropStartKey = () => writeUnsent(PLACE, '');

function keyOf(task: string): string {
  const [key = '', of] = JSON.parse(readUnsent(PLACE) || '[]') as string[];
  if (of === task) return key;
  const fresh = newId();
  writeUnsent(PLACE, JSON.stringify([fresh, task]));
  return fresh;
}

export async function startOnce(task: string, start: (key: string) => Promise<string>): Promise<string> {
  const key = keyOf(task);
  try {
    const runId = await start(key);
    dropStartKey();
    return runId;
  } catch (error) {
    if (error instanceof StartRefused) dropStartKey();
    throw error;
  }
}
