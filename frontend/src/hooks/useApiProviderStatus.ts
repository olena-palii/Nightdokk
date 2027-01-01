import { useMemo } from 'react';
import { api } from '@/api/client';
import { formatMinutes } from '@/domain/format';
import type { NodeHealth, ProviderId, ProviderLimit } from '@/domain/types';
import { useLiveData } from './useLiveData';

const PROVIDERS: readonly ProviderId[] = ['claude', 'codex', 'antigravity'];
const HEARTBEAT_LASTS = 2 * 60_000;

const read = async (signal: AbortSignal) => {
  const [nodes, limits] = await Promise.all([api.nodes(signal), api.limits(signal)]);
  return { nodes, limits, at: Date.now() };
};

type Answer = Awaited<ReturnType<typeof read>>;

function nodeHealth({ nodes, at }: Answer): NodeHealth {
  const local = nodes.find(({ transport }) => transport.kind === 'local');
  if (!local?.last_heartbeat_at || at - Date.parse(local.last_heartbeat_at) > HEARTBEAT_LASTS) return 'unknown';
  return local.status === 'online' ? 'online' : 'offline';
}

function limitOf(provider: ProviderId, { limits, at }: Answer): ProviderLimit {
  const resets = limits
    .filter((window) => window.provider === provider && window.remaining_pct === 0)
    .map(({ resets_at }) => (resets_at ? Date.parse(resets_at) : 0))
    .filter((reset) => reset > at);
  if (resets.length === 0) return { provider, windows: null };
  return { provider, windows: null, reachedResetsIn: formatMinutes(Math.ceil((Math.max(...resets) - at) / 60_000)) };
}

const NOTHING_KNOWN: Answer = { nodes: [], limits: [], at: 0 };

export function useApiProviderStatus() {
  const { data, problem } = useLiveData(read, { everyMs: 10_000 });
  return useMemo(() => {
    const answer = problem === null ? (data ?? NOTHING_KNOWN) : NOTHING_KNOWN;
    return { node: nodeHealth(answer), limits: PROVIDERS.map((provider) => limitOf(provider, answer)) };
  }, [data, problem]);
}
