import { Glyph } from './Glyph';
import type { WorkspacePage } from './pageRegistry';

export function PageIcon({ page }: { page: WorkspacePage }) {
  return <Glyph name={page} size={20} page={page} />;
}
