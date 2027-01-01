import { randomUUID } from 'node:crypto';
import { z } from 'zod';

export const Id = z.guid().toLowerCase();

export const newId = (): string => randomUUID();
