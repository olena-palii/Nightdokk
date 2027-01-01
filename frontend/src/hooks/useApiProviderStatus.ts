import { useMemo } from 'react';
import { api } from '@/api/client';
import { formatMinutes } from '@/domain/format';
import type { NodeHealth, ProviderId, ProviderLimit } from '@/domain/types';
import { useLiveData } from './useLiveData';

const PROVIDERS: readonly ProviderId[] = ['claude', 'codex', 'antigravity'];
const HEARTBEAT_LASTS = 2 * 60_000;

const DAY_MINUTES = 24 * 60;

const readNodes = async (signal: AbortSignal) => ({ nodes: await api.nodes(signal), at: Date.now() });
const readLimits = async (signal: AbortSignal) => ({ limits: await api.limits(signal), at: Date.now() });

type Nodes = Awaited<ReturnType<typeof readNodes>>;
type Limits = Awaited<ReturnType<typeof readLimits>>;

function nodeHealth({ nodes, at }: Nodes): NodeHealth {
  const local = nodes.find(({ transport }) => transport.kind === 'local');
  if (!local?.last_heartbeat_at || at - Date.parse(local.last_heartbeat_at) > HEARTBEAT_LASTS) return 'unknown';
  return local.status === 'online' ? 'online' : 'offline';
}

function timeLeft(minutes: number) {
  if (minutes < DAY_MINUTES) return formatMinutes(minutes);
  return `${String(Math.floor(minutes / DAY_MINUTES))}d ${String(Math.floor((minutes % DAY_MINUTES) / 60))}h`;
}

function limitOf(provider: ProviderId, { limits, at }: Limits): ProviderLimit {
  const resets = limits
    .filter((window) => window.provider === provider && window.remaining_pct === 0)
    .map(({ resets_at }) => (resets_at ? Date.parse(resets_at) : 0))
    .filter((reset) => reset > at);
  if (resets.length === 0) return { provider, windows: null };
  return { provider, windows: null, reachedResetsIn: timeLeft(Math.ceil((Math.max(...resets) - at) / 60_000)) };
}

const NO_NODES: Nodes = { nodes: [], at: 0 };
const NO_LIMITS: Limits = { limits: [], at: 0 };

function useAnswer<T>(read: (signal: AbortSignal) => Promise<T>, nothing: T): T {
  const { data, problem } = useLiveData(read, { everyMs: 10_000 });
  return problem === null ? (data ?? nothing) : nothing;
}

export function useApiProviderStatus() {
  const nodes = useAnswer(readNodes, NO_NODES);
  const limits = useAnswer(readLimits, NO_LIMITS);
  return useMemo(() => ({ node: nodeHealth(nodes), limits: PROVIDERS.map((provider) => limitOf(provider, limits)) }), [nodes, limits]);
}
