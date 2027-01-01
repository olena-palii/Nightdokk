import { z } from 'zod';
import { InvalidValueError } from '../core/errors.ts';
import { Time, timeOf } from '../core/time.ts';

const LARGEST_IN_SECONDS = 20_000_000_000;
const AWARE_TIME = /^(\d{4}-\d{2}-\d{2})[Tt _](\d{2}:\d{2})(:\d{2}(?:[.,]\d+)?)?([Zz]|[+-]\d{2}:?\d{2})$/;

const withColon = (zone: string): string => (zone.length === 5 ? `${zone.slice(0, 3)}:${zone.slice(3)}` : zone);

function isoOf(text: string): string {
  const found = AWARE_TIME.exec(text);
  if (found === null) return text;
  const [, date = '', minute = '', seconds = ':00', zone = ''] = found;
  return `${date}T${minute}${seconds.replace(',', '.')}${withColon(zone.toUpperCase())}`;
}

function timeOfMilliseconds(milliseconds: number): Time | null {
  try {
    return timeOf(new Date(milliseconds));
  } catch (error) {
    if (error instanceof InvalidValueError) return null;
    throw error;
  }
}

export const timeOfSeconds = (seconds: number): Time | null => timeOfMilliseconds(seconds * 1000);

export const AwareDatetime = z.string().transform(isoOf).pipe(Time);

function millisecondsIn(number: number): number {
  const unit = Math.abs(number) > LARGEST_IN_SECONDS ? 1 : 1000;
  const whole = Math.floor(number);
  const microseconds = Math.round((number - whole) * unit * 1000);
  return whole * unit + Math.floor(microseconds / 1000);
}

export const TimeInNumbers = z
  .number()
  .transform((number): string => timeOfMilliseconds(millisecondsIn(number)) ?? '')
  .pipe(Time);
