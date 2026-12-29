import { Glyph, isGlyphName } from './Glyph';
import { describeStage, stageTone, type StageTrackItem } from './StageTrack';

function StageGlyph({ id, size }: { id: string; size: number }) {
  return isGlyphName(id) ? <Glyph name={id} size={size} /> : null;
}

function StageNames({ items }: { items: readonly { id: string; shortLabel: string }[] }) {
  return (
    <div className="rail-names">
      <span className="sr-only">{items.map((item) => item.shortLabel).join(' ')}</span>
      {items.map((item) => (
        <span aria-hidden key={item.id}>
          <StageGlyph id={item.id} size={14} />
          {item.shortLabel}
        </span>
      ))}
    </div>
  );
}

export interface StageBarProps {
  items: readonly StageTrackItem[];
  commit?: string;
}

export function StageBar({ items, commit }: StageBarProps) {
  return (
    <div role="img" aria-label={'Stages. ' + items.map(describeStage).join('; ')} className="shift-rail">
      <StageNames items={items} />
      <div className="rail-marks">
        {items.map((item) => {
          const state = stageTone(item);
          const title = item.id === 'work' && state === 'done' && commit ? 'Commit ' + commit : describeStage(item);
          return (
            <span key={item.id} title={title} data-phase={state}>
              <i />
            </span>
          );
        })}
      </div>
    </div>
  );
}
