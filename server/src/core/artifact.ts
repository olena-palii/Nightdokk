import { z } from 'zod';
import { Id } from './ids.ts';
import { model } from './model.ts';
import { Time } from './time.ts';

const ArtifactDirection = z.enum(['agent_output', 'user_input']);
export type ArtifactDirection = z.infer<typeof ArtifactDirection>;

const staysInside = (path: string): boolean => !path.startsWith('/') && !path.split('/').includes('..');

export const Artifact = model({
  id: Id,
  session_id: Id,
  direction: ArtifactDirection,
  relative_path: z
    .string()
    .min(1, 'relative_path must not be empty')
    .refine(staysInside, "relative_path must be relative and must not contain '..'"),
  mime_type: z.string().min(1),
  size_bytes: z.int().min(0),
  created_at: Time,
});
export type Artifact = z.infer<typeof Artifact>;
