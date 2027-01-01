import type { Rollback } from '@/domain/rollback';
import { TODAY } from '@/domain/today';

export const ROLLBACK_SINCE = `${TODAY} 07:00`;

export const INSTALLED_AT = `${TODAY} 09:30`;

export const INITIAL_ROLLBACKS: readonly Rollback[] = [
  {
    id: 'rollback-1',
    projectId: 'nightdokk',
    date: TODAY,
    time: '10:41',
    target: 'h-133',
    by: 'you',
    reason: 'The list jumped while I was reading it',
  },
];
