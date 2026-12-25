import type { ProviderLimit } from '@/domain/types';
import { ChevronUp } from 'lucide-react';
import { useRef, useState } from 'react';
import { Popover, StateMark, useMediaQuery } from '@/ui';
import { ProviderLabel } from './ProviderLabel';

function quotaStatus(remainingPct: number) {
  if (remainingPct <= 20) return 'Low';
  if (remainingPct < 60) return 'Moderate';
  return 'Healthy';
}

function Level({ remainingPct }: { remainingPct: number }) {
  return (
    <span aria-hidden className="level" data-level={quotaStatus(remainingPct).toLowerCase()}>
      <span style={{ width: `${String(remainingPct)}%` }} />
    </span>
  );
}

function Beacon({ online }: { online: boolean }) {
  return (
    <span className="state-color" data-phase={online ? 'done' : 'failed'}>
      <StateMark state={online ? 'done' : 'failed'} />
    </span>
  );
}

export interface AiLimitsBarProps {
  limits: ProviderLimit[];
  nodeOnline?: boolean;
}

const WINDOW_NAMES = { '5h': 'Session · 5h', '7d': 'Weekly · 7d' } as const;

export function AiLimitsBar({ limits, nodeOnline = true }: AiLimitsBarProps) {
  const compact = useMediaQuery('(max-width: 975px)');
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const opener = { ref: trigger, type: 'button', 'aria-haspopup': true, 'aria-expanded': open, onClick: () => setOpen(!open) } as const;
  return (
    <div className="relative" role="group" aria-label="Provider limits">
      {compact ? (
        <button
          {...opener}
          aria-label="Show provider limits"
          className="inline-flex cursor-pointer items-center gap-3 border rounded-control border-(--token-button-edge) bg-surface-elevated px-2.5 py-1.5 text-style-caption">
          <ShortLimits limits={limits} />
          <span className="inline-flex items-center gap-1.5">
            <Beacon online={nodeOnline} />
            <span>{nodeOnline ? 'Online' : 'Offline'}</span>
            <ChevronUp size={13} aria-hidden className="text-text-faint max-[639px]:hidden" />
          </span>
        </button>
      ) : (
        <>
          <LimitsRow limits={limits} nodeOnline={nodeOnline} />
          <button
            {...opener}
            aria-label="Show provider limits"
            className="absolute -inset-1 cursor-pointer hover:ring-1 hover:ring-border-strong focus-visible:outline-2 focus-visible:outline-focus"
          />
        </>
      )}
      <Popover open={open} anchor={trigger} onClose={() => setOpen(false)} align="end" className="p-3">
        <LimitsDetail limits={limits} />
      </Popover>
    </div>
  );
}

function ShortLimits({ limits }: { limits: readonly ProviderLimit[] }) {
  return limits.map(({ provider, windows }) => (
    <span key={provider} className="quota quota-short" title={provider}>
      <ProviderLabel provider={provider} />
      <span className="grid">
        {windows === null ? '—' : windows.map(({ kind, remainingPct }) => <strong key={kind}>{remainingPct}%</strong>)}
      </span>
    </span>
  ));
}

function LimitsDetail({ limits }: { limits: readonly ProviderLimit[] }) {
  return (
    <div className="flex w-72 max-w-full flex-col gap-3" role="group" aria-label="Provider limits in detail">
      {limits.map((limit) => (
        <section key={limit.provider} aria-label={`${limit.provider} limits in detail`} className="flex flex-col gap-1.5">
          <ProviderLabel provider={limit.provider} />
          {limit.windows === null ? (
            <p className="text-style-caption text-text-muted">Limits unavailable</p>
          ) : (
            limit.windows.map(({ kind, remainingPct, resetsIn }) => {
              const label = quotaStatus(remainingPct);
              return (
                <div key={kind} className="grid grid-cols-[6.5rem_1fr_auto] items-center gap-x-2 text-style-caption tabular-nums">
                  <span className="text-text-secondary">{WINDOW_NAMES[kind]}</span>
                  <span
                    role="meter"
                    aria-label={`${limit.provider} ${WINDOW_NAMES[kind]} left · ${label}`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={remainingPct}>
                    <Level remainingPct={remainingPct} />
                  </span>
                  <strong className="font-medium text-heading">{remainingPct}% left</strong>
                  <span className="col-span-3 text-right text-text-muted">resets in {resetsIn}</span>
                </div>
              );
            })
          )}
        </section>
      ))}
    </div>
  );
}

function LimitsRow({ limits, nodeOnline = true }: AiLimitsBarProps) {
  const nodeStatus = nodeOnline ? 'Online' : 'Offline';
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-style-caption tabular-nums">
      {limits.map((limit) => (
        <div key={limit.provider} className="quota" title={limit.provider} role="group" aria-label={`${limit.provider} limits`}>
          <ProviderLabel provider={limit.provider} />
          <div className="grid">
            {limit.windows === null ? (
              <span className="text-text-muted">unavailable</span>
            ) : (
              limit.windows.map(({ kind, remainingPct, resetsIn }) => {
                const label = quotaStatus(remainingPct);
                const detail = `${label} · Resets in ${resetsIn}`;
                return (
                  <span
                    key={kind}
                    role="meter"
                    aria-label={`${limit.provider} ${kind} remaining · ${detail}`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={remainingPct}
                    title={`${String(remainingPct)}% remaining · ${detail}`}>
                    <span>{kind}</span> <Level remainingPct={remainingPct} />
                    <strong>{remainingPct}%</strong>
                  </span>
                );
              })
            )}
          </div>
        </div>
      ))}
      <div className="beacon" title={'Local Podman node · ' + nodeStatus}>
        <Beacon online={nodeOnline} />
        <span className="sr-only">node</span>
        <span>{nodeStatus}</span>
      </div>
    </div>
  );
}
