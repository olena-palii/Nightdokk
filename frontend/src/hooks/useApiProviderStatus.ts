import { useEffect, useMemo, useState } from 'react';
import { api } from '@/api/client';
import { formatMinutes } from '@/domain/format';
import type { NodeHealth, ProviderId, ProviderLimit } from '@/domain/types';
import { useLiveData } from './useLiveData';

const PROVIDERS: readonly ProviderId[] = ['claude', 'codex', 'antigravity'];
const HEARTBEAT_LASTS = 2 * 60_000;
const POLL_MS = 10_000;

const DAY_MINUTES = 24 * 60;

const readNodes = (signal: AbortSignal) => api.nodes(signal);
const readLimits = async (signal: AbortSignal) => {
  const { body, at } = await api.limits(signal);
  return { limits: body, clockAhead: at - Date.now() };
};

type Nodes = Awaited<ReturnType<typeof readNodes>>;
type Limits = Awaited<ReturnType<typeof readLimits>>['limits'];

function nodeHealth({ body, at }: Nodes): NodeHealth {
  const local = body.find(({ transport }) => transport.kind === 'local');
  if (!local?.last_heartbeat_at || at - Date.parse(local.last_heartbeat_at) > HEARTBEAT_LASTS) return 'unknown';
  return local.status === 'online' ? 'online' : 'offline';
}

function timeLeft(minutes: number) {
  if (minutes < DAY_MINUTES) return formatMinutes(minutes);
  return `${String(Math.floor(minutes / DAY_MINUTES))}d ${String(Math.floor((minutes % DAY_MINUTES) / 60))}h`;
}

function limitOf(provider: ProviderId, limits: Limits, now: number): ProviderLimit {
  const resets = limits
    .filter((window) => window.provider === provider && window.remaining_pct === 0)
    .map(({ resets_at }) => (resets_at ? Date.parse(resets_at) : 0))
    .filter((reset) => reset > now);
  if (resets.length === 0) return { provider, windows: null };
  return { provider, windows: null, reachedResetsIn: timeLeft(Math.ceil((Math.max(...resets) - now) / 60_000)) };
}

const NO_NODES: Nodes = { body: [], at: 0 };

function useBrowserTime() {
  const [time, setTime] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setTime(Date.now()), POLL_MS);
    return () => window.clearInterval(timer);
  }, []);
  return time;
}

export function useApiProviderStatus() {
  const nodes = useLiveData(readNodes, { everyMs: POLL_MS });
  const limits = useLiveData(readLimits, { everyMs: POLL_MS });
  const node = nodeHealth(nodes.problem === null ? (nodes.data ?? NO_NODES) : NO_NODES);
  const time = useBrowserTime();
  return useMemo(() => {
    const { limits: known, clockAhead } = limits.data ?? { limits: [], clockAhead: 0 };
    return { node, limits: PROVIDERS.map((provider) => limitOf(provider, known, time + clockAhead)) };
  }, [node, limits.data, time]);
}
