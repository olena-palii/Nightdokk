import { Glyph } from './Glyph';
import type { NavPage } from './crewRegistry';

export function PageIcon({ page }: { page: NavPage }) {
  return <Glyph name={page} size={20} page={page} />;
}
