import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '@/api/client';
import { formatMinutes } from '@/domain/format';
import type { NodeHealth, ProviderId, ProviderLimit } from '@/domain/types';
import { useLiveData } from './useLiveData';

const PROVIDERS: readonly ProviderId[] = ['claude', 'codex', 'antigravity'];
const HEARTBEAT_LASTS = 2 * 60_000;
const POLL_MS = 10_000;

const DAY_MINUTES = 24 * 60;
const PERCENTAGE_LASTS = 2 * 60 * 60_000;

const readNodes = (signal: AbortSignal) => api.nodes(signal);
const readLimits = async (signal: AbortSignal) => {
  const { body, at } = await api.limits(signal);
  return { limits: body, clockAhead: at - Date.now() };
};

const readSignIns = (signal: AbortSignal) => api.signIns(signal);

type SignIns = Awaited<ReturnType<typeof readSignIns>>;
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
  const resetsIn = (reset: number) => timeLeft(Math.ceil((reset - now) / 60_000));
  const current = limits
    .filter((window) => window.provider === provider)
    .map((window) => ({ ...window, reset: window.resets_at === null ? null : Date.parse(window.resets_at) }))
    .filter(({ reset }) => reset === null || reset > now);
  const refused = current.flatMap(({ source, reset }) => (source === 'rate_limit_signal' && reset !== null ? [reset] : []));
  if (refused.length > 0) return { provider, windows: null, reachedResetsIn: resetsIn(Math.max(...refused)) };
  const windows = current.flatMap(({ window_kind: kind, remaining_pct: left, reset, updated_at }) => {
    const isOld = now - Date.parse(updated_at) > PERCENTAGE_LASTS;
    if (left === null || (isOld && (left > 0 || reset === null))) return [];
    return [{ kind, remainingPct: Math.ceil(left), ...(reset !== null && { resetsIn: resetsIn(reset) }) }];
  });
  return { provider, windows: windows.length > 0 ? windows : null };
}

function signInOf(provider: ProviderId, signIns: SignIns): Pick<ProviderLimit, 'signIn'> {
  const known = signIns.find((signIn) => signIn.provider === provider);
  if (known?.works !== false) return {};
  return { signIn: known.may_try ? 'trying' : 'missing' };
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
  const { data: signIns, change } = useLiveData(readSignIns, { everyMs: POLL_MS });
  const onTryAgain = useCallback(
    async (provider: ProviderId) => {
      const answer = await api.trySignInAgain(provider);
      change((known) => [...(known ?? []).filter((signIn) => signIn.provider !== provider), answer]);
    },
    [change],
  );
  const node = nodeHealth(nodes.problem === null ? (nodes.data ?? NO_NODES) : NO_NODES);
  const time = useBrowserTime();
  return useMemo(() => {
    const { limits: known, clockAhead } = limits.data ?? { limits: [], clockAhead: 0 };
    const shown = PROVIDERS.map((provider) => ({
      ...limitOf(provider, known, time + clockAhead),
      ...signInOf(provider, signIns ?? []),
    }));
    return { node, limits: shown, onTryAgain };
  }, [node, limits.data, time, signIns, onTryAgain]);
}
