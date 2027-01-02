import type { Rollback } from '@/domain/rollback';
import type { ReportedProblem } from "@/domain/leadRollback";
import { TODAY } from '@/domain/today';

export const ROLLBACK_SINCE = `${TODAY} 07:00`;

export const INSTALLED_AT = `${TODAY} 09:30`;

export const INITIAL_ROLLBACKS: readonly Rollback[] = [
  {
    id: 'rollback-3',
    projectId: 'nightdokk',
    date: '2026-12-07',
    time: '18:30',
    target: 'h-136',
    by: 'you',
    reason: '',
  },
  {
    id: 'rollback-2',
    projectId: 'nightdokk',
    date: '2026-12-09',
    time: '08:15',
    target: 'h-137',
    by: 'the lead',
    reason: 'It hid alerts that waited for you',
  },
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

export const REPORTED_PROBLEMS: readonly ReportedProblem[] = [
  { says: 'The queue on a run stays empty', words: ['queue', 'empty'], target: 'h-132', proven: true },
  { says: 'The chat is hard to read on my phone', words: ['chat', 'phone'], target: 'h-130', proven: false },
];
