import { Glyph } from './Glyph';
import type { OwnedPage } from './crewRegistry';

export type Destination = OwnedPage | 'home' | 'needs-you' | 'running' | 'runs' | 'finished' | 'newest';

export function PageIcon({ page }: { page: Destination }) {
  return <Glyph name={page} size={20} page={page} />;
}
