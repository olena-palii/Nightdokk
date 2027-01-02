import { z } from 'zod';

export const countCharacters = (text: string): number => Array.from(text).length;

export const textOf = (minLength: number, maxLength: number) =>
  z
    .string()
    .refine((text) => countCharacters(text) >= minLength, `Too short: at least ${String(minLength)} characters`)
    .refine((text) => countCharacters(text) <= maxLength, `Too long: at most ${String(maxLength)} characters`)
    .meta({ minLength, maxLength });
