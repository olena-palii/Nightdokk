import { NOW, TODAY } from '@/domain/today';

let given = 0;

export function momentNow(): string {
  given += 1;
  return `${TODAY} ${NOW}:${(given / 1000).toFixed(3).padStart(6, '0')}`;
}
