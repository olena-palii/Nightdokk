import { createContext, useContext } from 'react';
import { formatRoute } from '@/domain/route';
import { cx, focusRing } from '@/ui';
import { agents, skills } from '@/features/definition-texts/definitions';

export const PreventionOrigin = createContext<string | undefined>(undefined);

interface DefinitionLinkProps {
  name: string;
  label?: string;
  'aria-label'?: string;
  version?: number;
  understated?: boolean;
}

export function DefinitionLink({ name, label = name, 'aria-label': ariaLabel, version, understated }: DefinitionLinkProps) {
  const preventionTag = useContext(PreventionOrigin);
  const revision = version !== undefined ? `v${String(version)}` : undefined;
  return (
    <a
      aria-label={ariaLabel}
      className={cx('hover:text-heading', !understated && 'underline decoration-border-strong underline-offset-3', focusRing)}
      href={formatRoute({ page: 'library', name, version: revision, preventionTag })}
      onClick={(event) => event.stopPropagation()}>
      {label}
      {revision && ` ${revision}`}
    </a>
  );
}

export function renderAgentTag(tag: string) {
  return Object.hasOwn(agents, tag) || Object.hasOwn(skills, tag) ? <DefinitionLink name={tag} understated /> : tag;
}
