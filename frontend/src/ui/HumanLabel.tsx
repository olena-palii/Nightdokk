import { Glyph } from './Glyph';

export function HumanIcon() {
  return (
    <span aria-hidden="true" className="worker-icon worker-tile">
      <Glyph name="review" size={20} />
    </span>
  );
}

export function HumanLabel() {
  return (
    <span className="inline-flex items-center gap-1.5 text-style-caption text-text-muted">
      <HumanIcon />
      You
    </span>
  );
}
