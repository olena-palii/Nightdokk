import { statSync } from 'node:fs';
import path from 'node:path';
import type { PageVersionReader } from '../../core/updates.ts';

const BUILT = 'frontend/dist';

export function newerPages(pageVersion: PageVersionReader | null): string | null {
  const page = pageVersion?.() ?? null;
  return page === null ? null : path.join(page.folder, BUILT);
}

export function builtSite(installed: string | null): string | null {
  if (installed === null) return null;
  const site = path.join(installed, BUILT);
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- our own folder
  return statSync(path.join(site, 'index.html'), { throwIfNoEntry: false })?.isFile() ? site : null;
}
