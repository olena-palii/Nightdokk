import type { ProviderId } from '@/domain/types';
import antigravity from './icons/antigravity.svg';
import claude from './icons/claude.svg';
import codex from './icons/codex.svg';

const providerIcons: Record<ProviderId, string> = { claude, codex, antigravity };

export function ProviderIcon({ provider }: { provider: ProviderId }) {
  return <img src={providerIcons[provider]} width={14} height={14} alt="" className="shrink-0" />;
}

export function ProviderLabel({ provider }: { provider: ProviderId }) {
  return (
    <span className="inline-flex items-center gap-1 font-semibold capitalize text-heading">
      <ProviderIcon provider={provider} />
      {provider}
    </span>
  );
}
