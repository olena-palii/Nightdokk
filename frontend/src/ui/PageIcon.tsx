import { Glyph } from './Glyph';
import type { OwnedPage } from './crewRegistry';

export function PageIcon({ page }: { page: OwnedPage }) {
  return <Glyph name={page} size={20} page={page} />;
}
