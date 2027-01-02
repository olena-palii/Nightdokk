import { z } from '@hono/zod-openapi';
import { Artifact } from '../core/artifact.ts';
import { LocalTransport, Node, ProjectTheme } from '../core/project.ts';
import { LimitWindow } from '../core/usage.ts';
import { named } from './describe.ts';

named('LocalTransport', LocalTransport);
const RemoteTransport = named(
  'RemoteAgentTransport',
  z.strictObject({ kind: z.literal('remote_agent'), endpoint: z.string().meta({ minLength: 1, pattern: '^https?://' }) }),
);

const { shape } = Node.unwrap();
export const NodeAnswer = named(
  'Node',
  z.strictObject({
    ...shape,
    transport: z.discriminatedUnion('kind', [LocalTransport, RemoteTransport]),
    capabilities: shape.capabilities.meta({ uniqueItems: true }),
  }),
);

export const LimitAnswer = named('LimitWindow', LimitWindow);

export const ThemeAnswer = named('ProjectTheme-Output', ProjectTheme);

const theme = ProjectTheme.unwrap().shape;
export const ThemeInput = named(
  'ProjectTheme-Input',
  z.strictObject({
    accent_color: theme.accent_color.unwrap().optional(),
    background_style: theme.background_style.unwrap().optional(),
    badge_icon: theme.badge_icon.unwrap().optional(),
  }),
);

export const ArtifactAnswer = named('Artifact', z.strictObject({ ...Artifact.unwrap().shape, relative_path: z.string() }));

const tokenCounts = {
  input_tokens: z.int(),
  output_tokens: z.int(),
  cache_read_tokens: z.int().default(0),
  cache_write_tokens: z.int().default(0),
};
export const TokenCountsAnswer = named('TokenCounts', z.object(tokenCounts));

const ModelUsage = named('ModelUsage', z.object({ ...tokenCounts, model: z.string().nullable() }));
export const SessionUsage = named('SessionUsage', z.object({ by_model: z.array(ModelUsage).readonly(), totals: TokenCountsAnswer }));
export type SessionUsage = Readonly<z.output<typeof SessionUsage>>;
