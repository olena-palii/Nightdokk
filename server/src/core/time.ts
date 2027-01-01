import { z } from 'zod';
import { InvalidValueError } from './errors.ts';

const YEARS_1_TO_9999 = /^(?!0000)\d{4}-/;

const isInRange = (text: string): boolean => {
  const date = new Date(text);
  return !Number.isNaN(date.getTime()) && YEARS_1_TO_9999.test(date.toISOString());
};

export const Time = z.iso
  .datetime({ offset: true, abort: true })
  .refine(isInRange, { error: 'The year must be from 1 to 9999', abort: true })
  .overwrite((text) => new Date(text).toISOString())
  .brand<'Time'>();
export type Time = z.infer<typeof Time>;

export function timeOf(date: Date): Time {
  const text = Number.isNaN(date.getTime()) ? '' : date.toISOString();
  if (!YEARS_1_TO_9999.test(text)) throw new InvalidValueError('The time is not in the years 1 to 9999');
  return text as Time;
}

export const later = (time: Time, milliseconds: number): Time => timeOf(new Date(Date.parse(time) + milliseconds));

export const millisecondsBetween = (from: Time, to: Time): number => Date.parse(to) - Date.parse(from);
