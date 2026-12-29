import type { ReactNode } from 'react';
import { updateContents, type RunningVersion } from '@/domain/updates';
import { Commits } from './Commits';

interface Props {
  version: RunningVersion | null;
  canInstall: boolean;
  children: ReactNode;
}

export function UpdateContents({ version, canInstall, children }: Props) {
  const contents = version && updateContents(version);
  if (!contents) return children;
  return (
    <section aria-label="What this update brings" className="space-y-3">
      <div>
        <h3 className="text-style-subheading">What this update brings</h3>
        {canInstall ? <p className="text-style-body">{contents.summary}</p> : null}
        {canInstall && contents.atComputer ? <p className="text-style-body font-semibold">{contents.atComputer}</p> : null}
      </div>
      {children}
      <Commits commits={version.missing} count={version.behind} />
    </section>
  );
}
