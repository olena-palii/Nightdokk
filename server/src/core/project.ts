import { createHash } from 'node:crypto';
import { z } from 'zod';
import { Id } from './ids.ts';
import { model } from './model.ts';
import { textOf } from './text.ts';
import { Time } from './time.ts';

const withoutEmptyParts = (path: string): string =>
  `/${path
    .split('/')
    .filter((part) => part !== '' && part !== '.')
    .join('/')}`;

const absolutePath = (name: string) => z.string().startsWith('/', `${name} must be an absolute path`).overwrite(withoutEmptyParts);

export const CommitSha = z.string().regex(/^[0-9a-f]{40}$/);

const NodeCapability = z.enum(['cpu', 'xvfb', 'gpu']);
export type NodeCapability = z.infer<typeof NodeCapability>;
const NodeStatus = z.enum(['online', 'offline', 'degraded']);
export type NodeStatus = z.infer<typeof NodeStatus>;

export const LocalTransport = model({ kind: z.literal('local') });
export const RemoteAgentTransport = model({
  kind: z.literal('remote_agent'),
  endpoint: z.string().regex(/^https?:\/\//),
});
export const NodeTransport = z.discriminatedUnion('kind', [LocalTransport, RemoteAgentTransport]);
export type NodeTransport = z.infer<typeof NodeTransport>;

export const Node = model({
  id: Id,
  name: z.string().min(1),
  transport: NodeTransport,
  capabilities: z
    .array(NodeCapability)
    .refine((found) => found.includes('cpu'), "Node capabilities must always include 'cpu'")
    .overwrite((found) => [...new Set(found)])
    .readonly(),
  status: NodeStatus,
  last_heartbeat_at: Time.nullable().default(null),
  created_at: Time,
});
export type Node = z.infer<typeof Node>;

export const ProjectTheme = model({
  accent_color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .nullable()
    .default(null),
  background_style: z.enum(['solid', 'tint', 'gradient']).nullable().default(null),
  badge_icon: textOf(1, 64).nullable().default(null),
});
export type ProjectTheme = z.infer<typeof ProjectTheme>;

export const Project = model({
  id: Id,
  name: textOf(1, 100),
  repo_path: absolutePath('repo_path'),
  worktrees_root: absolutePath('worktrees_root').nullable().default(null),
  default_branch: z.string().min(1).default('main'),
  theme: ProjectTheme.prefault({}),
  created_at: Time,
});
export type Project = z.infer<typeof Project>;

const worktreeShape = { path: absolutePath('WorktreeInfo.path'), branch: z.string().nullable().default(null), head_sha: CommitSha };
export const WorktreeInfo = model(worktreeShape);
export type WorktreeInfo = z.infer<typeof WorktreeInfo>;
export const WorktreeStatus = model({ ...worktreeShape, is_dirty: z.boolean() });
export type WorktreeStatus = z.infer<typeof WorktreeStatus>;

export const SnapshotKind = z.enum(['session', 'orchestrator']);
export type SnapshotKind = z.infer<typeof SnapshotKind>;

export const sha256Of = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');

export const ConfigSnapshot = z
  .strictObject({
    id: Id,
    kind: SnapshotKind,
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    payload_json: z.string(),
    created_at: Time,
  })
  .refine(({ sha256, payload_json }) => sha256 === sha256Of(payload_json), 'sha256 does not match payload_json digest')
  .readonly();
export type ConfigSnapshot = z.infer<typeof ConfigSnapshot>;
